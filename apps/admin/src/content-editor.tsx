import { useEffect, useRef, useState } from 'react';
import { MediaPanel } from './media-panel';
import { PublicationPanel, PublicationJobs } from './publication-panel';
import type { PublishAction } from './publication-panel';
import { Dashboard, TaxonomyWorkspace, useTaxonomy } from './admin-overview';
import { ContentPreview } from './content-preview';
import type { ChangeEvent } from 'react';

declare const __PUBLIC_SITE_URL__: string;
type Kind='posts'|'projects'|'pages';
type Fields=Record<string,unknown>;
interface Entry {type:Kind;id:string;body:string;frontmatter:Fields;version:number;baseRevision:string|null;updatedAt:number}
type Item=Omit<Entry,'body'>&{dirty:boolean};
type GitStatus='connected'|'unavailable'|'not-configured';
type Detail={entry:Entry;dirty:boolean;gitStatus:GitStatus;remoteChanged:boolean};
type SaveInput=Pick<Entry,'body'|'frontmatter'>;
type ApiErrorData={code:string;message:string;details?:unknown};
class ApiError extends Error {
  readonly data:ApiErrorData;
  constructor(data:ApiErrorData){super(data.message);this.data=data;}
}
const kinds:Record<Kind,string>={posts:'글',projects:'프로젝트',pages:'소개'};
const str=(v:unknown)=>typeof v==='string'?v:'';
const csv=(v:unknown)=>Array.isArray(v)?v.join(', '):'';
const obj=(v:unknown):Fields=>v&&typeof v==='object'&&!Array.isArray(v)?v as Fields:{};
const split=(s:string)=>[...new Set(s.split(',').map(v=>v.trim()).filter(Boolean))];
const equal=(a:SaveInput,b:SaveInput)=>a.body===b.body&&JSON.stringify(a.frontmatter)===JSON.stringify(b.frontmatter);
function publicUrl(item:Item){
  if(item.frontmatter.status!=='published'||!item.baseRevision)return null;
  const slug=str(item.frontmatter.slug);
  if(item.type==='pages')return new URL('about/',__PUBLIC_SITE_URL__).href;
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return null;
  return new URL((item.type==='posts'?'blog/':'projects/')+slug+'/',__PUBLIC_SITE_URL__).href;
}
const route=(kind:Kind,id?:string)=>'/api/content/'+kind+(id?'/'+encodeURIComponent(id):'');
async function api<T>(path:string,csrf:string,method='GET',data?:unknown):Promise<T>{
  const response=await fetch(path,{method,cache:'no-store',credentials:'same-origin',headers:{'X-CSRF-Token':csrf,...(data===undefined?{}:{'Content-Type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(30000)});
  const value:unknown=await response.json();
  if(!response.ok){const x=obj(value);throw new ApiError({code:str(x.code)||'REQUEST_FAILED',message:str(x.message)||'연결을 확인하고 다시 시도하세요.',details:x.details});}
  return value as T;
}
const errorMessage=(e:unknown)=>e instanceof Error?e.message:'저장하지 못했습니다. 다시 시도하세요.';
function ListField({label,value,onChange,disabled}:{label:string;value:unknown;onChange:(value:string[])=>void;disabled:boolean}){
  const [raw,setRaw]=useState(csv(value));
  useEffect(()=>{setRaw(previous=>JSON.stringify(split(previous))===JSON.stringify(Array.isArray(value)?value:[])?previous:csv(value));},[value]);
  return <label>{label}<input value={raw} onChange={e=>{setRaw(e.target.value);onChange(split(e.target.value));}} disabled={disabled}/></label>;
}
function Editor({initial,csrf,onClose,onLogout,busyLogout}:{initial:Detail;csrf:string;onClose:()=>void;onLogout:()=>void;busyLogout:boolean}){
  const [draft,setDraft]=useState<SaveInput>({body:initial.entry.body,frontmatter:initial.entry.frontmatter});
  const [saved,setSaved]=useState(initial.entry);
  const [status,setStatus]=useState(initial.dirty?'임시저장됨':'편집 준비');
  const [error,setError]=useState<ApiErrorData|null>(null);
  const [working,setWorking]=useState(false);
  const [preview,setPreview]=useState(false);
  const [advanced,setAdvanced]=useState<string|null>(null);
  const [advancedError,setAdvancedError]=useState('');
  const [gitSaved,setGitSaved]=useState(!initial.dirty);
  const current=useRef(draft),persisted=useRef(saved),inFlight=useRef<Promise<boolean>|null>(null),blocked=useRef(false),workingRef=useRef(false),composing=useRef(false),editor=useRef<HTMLTextAreaElement>(null);
  const advancedRef=useRef(false),advancedBase=useRef('');
  const pending=!equal(draft,saved);
  function change(next:SaveInput){current.current=next;setDraft(next);setGitSaved(false);setStatus('저장 대기'); if(error?.code!=='DRAFT_CONFLICT'&&error?.code!=='GIT_CONFLICT'){blocked.current=false;setError(null);}}
  const field=(key:string,value:unknown)=>{const f={...current.current.frontmatter};if(value===undefined)delete f[key];else f[key]=value;change({...current.current,frontmatter:f});};
  function seo(key:string,value:string){const f={...obj(current.current.frontmatter.seo)};if(value)f[key]=value;else delete f[key];field('seo',Object.keys(f).length?f:undefined);}
  function applyError(e:unknown){const value=e instanceof ApiError?e.data:{code:'CONNECTION',message:errorMessage(e)};blocked.current=value.code==='DRAFT_CONFLICT';setError(value);setStatus('저장 실패');}
  function flush():Promise<boolean>{
    if(inFlight.current)return inFlight.current.then(ok=>ok&&!equal(current.current,persisted.current)?flush():ok);
    if(blocked.current)return Promise.resolve(false);
    if(equal(current.current,persisted.current)&&persisted.current.version>0)return Promise.resolve(true);
    const snapshot=current.current,base=persisted.current;
    setStatus('임시저장 중…');
    const task=api<Entry>(route(base.type,base.id)+'/draft',csrf,'PUT',{...snapshot,version:base.version,baseRevision:base.baseRevision}).then(next=>{
      persisted.current=next;setSaved(next);setStatus(equal(current.current,next)?'임시저장됨':'저장 대기');setError(prev=>prev?.code==='GIT_CONFLICT'?prev:null);return true;
    }).catch(e=>{applyError(e);return false;}).finally(()=>{inFlight.current=null;});
    inFlight.current=task;return task;
  }
  useEffect(()=>{
    if(!pending||working||(error&&error.code!=='GIT_CONFLICT')||composing.current)return;
    const timer=window.setTimeout(()=>{void flush();},2000);
    return ()=>window.clearTimeout(timer);
    // The current entry and its server version are held separately from editable text.
  },[draft,saved,pending,error,working]);
  useEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{if(!equal(current.current,persisted.current)||inFlight.current||advancedRef.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[]);
  function leave(action:()=>void){
    if(workingRef.current||inFlight.current){setStatus('저장이 끝날 때까지 기다려 주세요.');return;}
    if((!equal(current.current,persisted.current)||advancedRef.current)&&!window.confirm('아직 서버에 저장되지 않은 변경이 있습니다. 화면을 나갈까요?'))return;
    action();
  }
  async function commit(){
    if(workingRef.current||advancedRef.current||blocked.current)return;
    workingRef.current=true;setWorking(true);
    try{
      if(!await flush())return;
      const e=persisted.current;
      setStatus('Git 원본 저장 중…');
      const result=await api<{entry:Entry;dirty:boolean;commit:string}>(route(e.type,e.id)+'/commit',csrf,'POST',{version:e.version,baseRevision:e.baseRevision});
      persisted.current=result.entry;current.current={body:result.entry.body,frontmatter:result.entry.frontmatter};setSaved(result.entry);setDraft(current.current);setGitSaved(!result.dirty);setStatus(result.dirty?'임시저장됨':'원본 저장됨');setError(null);
    }catch(e){applyError(e);}finally{setWorking(false);workingRef.current=false;}
  }
  async function requestPublication(action:PublishAction):Promise<boolean>{
    if(workingRef.current||advancedRef.current||blocked.current||!gitSaved||pending)return false;
    workingRef.current=true;setWorking(true);
    try{
      if(!await flush())return false;
      const e=persisted.current;
      setStatus('발행용 Git 버전 확인 중…');
      const result=await api<{entry:Entry}>('/api/publication/request/'+e.type+'/'+encodeURIComponent(e.id),csrf,'POST',{version:e.version,baseRevision:e.baseRevision,action,confirmed:true});
      persisted.current=result.entry;current.current={body:result.entry.body,frontmatter:result.entry.frontmatter};setSaved(result.entry);setDraft(current.current);
      setGitSaved(true);setStatus('원본 저장됨 · 발행 작업 확인');setError(null);return true;
    }catch(e){applyError(e);setStatus('발행 요청 확인 필요');return false;}
    finally{setWorking(false);workingRef.current=false;}
  }
  async function rebase(){
    if(!error||error.code!=='GIT_CONFLICT'||workingRef.current||advancedRef.current)return;
    if(!window.confirm('최신 Git 원본과 편집본을 비교했나요? 현재 편집 내용을 유지한 채 최신 원본 기준으로 변경합니다. Git 저장은 다시 직접 실행해야 합니다.'))return;
    const revision=error.details===null?null:obj(error.details).revision;
    if(revision!==null&&typeof revision!=='string')return;
    workingRef.current=true;setWorking(true);
    try{
      if(!await flush())return;
      const e=persisted.current;
      const next=await api<Entry>(route(e.type,e.id)+'/rebase',csrf,'POST',{version:e.version,revision});
      persisted.current=next;setSaved(next);setGitSaved(false);setStatus('비교 확인됨 · 저장 대기');setError(null);
    }catch(e){applyError(e);}finally{workingRef.current=false;setWorking(false);}
  }
  function reloadDraft(){
    const target=obj(error?.details);
    if(typeof target.body!=='string'||typeof target.version!=='number'||!window.confirm('현재 화면의 미저장 변경을 버리고 다른 탭의 편집본을 불러올까요?'))return;
    const next=target as unknown as Entry;
    persisted.current=next;current.current={body:next.body,frontmatter:next.frontmatter};setSaved(next);setDraft(current.current);setError(null);blocked.current=false;setStatus('서버 편집본 불러옴');setGitSaved(false);
  }
  function toolbar(before:string,after=''){
    const input=editor.current;if(!input||working)return;
    const start=input.selectionStart,end=input.selectionEnd,text=current.current.body;
    change({...current.current,body:text.slice(0,start)+before+text.slice(start,end)+after+text.slice(end)});
    requestAnimationFrame(()=>{input.focus();input.setSelectionRange(start+before.length,end+before.length);});
  }
  const taxonomy=useTaxonomy(csrf,initial.entry.type!=='pages');
  const f=draft.frontmatter,seoFields=obj(f.seo);
  const input=(name:string,key:string,placeholder='',optional=false)=> <label>{name}<input value={str(f[key])} placeholder={placeholder} onChange={e=>field(key,optional&&!e.target.value?undefined:e.target.value)} disabled={working}/></label>;
  const errorDetails=obj(error?.details);
  return <main className="workspace">
    <header className="workspace-header"><div><p className="eyebrow">해 뜰 때까지 / 관리자</p><h1>{str(f.title)||'제목 없는 '+kinds[initial.entry.type]}</h1><p className="meta">{initial.entry.id} · {str(f.status)||'draft'}</p></div><div className="controls"><button type="button" className="action-secondary" onClick={()=>leave(onClose)}>목록</button><button type="button" className="action-secondary" disabled={busyLogout} onClick={()=>leave(onLogout)}>로그아웃</button></div></header>
    <div className="savebar"><div aria-live="polite"><strong>{status}</strong><span className="meta"> · {gitSaved?'원본과 일치':'Git 저장 전'}</span></div><div className="controls"><button className="action-secondary" type="button" aria-pressed={preview} onClick={()=>setPreview(v=>!v)}>{preview?'미리보기 닫기':'미리보기'}</button><button className="action-secondary" type="button" disabled={working||blocked.current||advanced!==null} onClick={()=>{void flush();}}>임시저장</button><button className="action" type="button" disabled={working||blocked.current||advanced!==null||(gitSaved&&!pending)} onClick={()=>{void commit();}}>{working?'처리 중…':'Git에 저장'}</button></div></div>
    {initial.gitStatus!=='connected'&&<p className="notice">Git 연결을 확인하세요. 연결되지 않아도 SQLite에 임시저장할 수 있습니다.</p>}
    {initial.remoteChanged&&<p className="notice">Git 원본 변경이 감지되었습니다. Git 저장 시 최신 원본을 비교합니다.</p>}
    {error&&<section className="notice" role="alert"><strong>{error.message}</strong>{Array.isArray(error.details)&&<ul>{error.details.map((value,i)=><li key={i}>{str(obj(value).field)}: {str(obj(value).message)}</li>)}</ul>}
      {error.code==='DRAFT_CONFLICT'&&<><p>다른 탭의 편집 내용을 확인하세요. 현재 입력은 그대로 유지됩니다.</p><pre>{str(errorDetails.body)}</pre><button className="action-secondary" onClick={reloadDraft}>다른 탭 편집본 불러오기</button></>}
      {error.code==='GIT_CONFLICT'&&<><p>최신 Git 원본과 현재 편집본을 비교한 뒤 필요한 내용을 직접 반영하세요.</p><pre>{error.details===null?'원본이 삭제되었습니다.':str(errorDetails.body)}</pre><details><summary>원본 메타데이터</summary><pre>{JSON.stringify(errorDetails.frontmatter??{},null,2)}</pre></details><button className="action-secondary" disabled={working} onClick={()=>{void rebase();}}>비교 확인 · 최신 원본 기준으로 변경</button></>}
    </section>}
    <PublicationPanel type={saved.type} id={saved.id} version={saved.version} csrf={csrf} disabled={working||blocked.current||advanced!==null||!gitSaved||pending||!saved.baseRevision||!!error} request={requestPublication}/>
    {preview&&<ContentPreview target={initial.entry} body={draft.body} fields={f} csrf={csrf}/>}
    <div className="editor-layout"><section className="editor-main" aria-label="본문 편집">
      <label className="title-field">제목<input value={str(f.title)} onChange={e=>field('title',e.target.value)} maxLength={120} disabled={working} placeholder="글 제목"/></label>
      <label>설명 <span className="meta">{str(f.description).length}/200</span><textarea rows={2} value={str(f.description)} onChange={e=>field('description',e.target.value)} disabled={working}/></label>
      <div className="toolbar" aria-label="Markdown 도구">{[['제목','## '],['굵게','**','**'],['코드','`','`'],['코드 블록','\n```\n','\n```\n'],['목록','- '],['인용','> '],['링크','[','](https://)']].map(([name,b,a])=><button type="button" className="action-secondary" key={name} disabled={working} onClick={()=>toolbar(b??'',a)}>{name}</button>)}</div>
      <label>Markdown 본문<textarea ref={editor} className="markdown" value={draft.body} onChange={(e:ChangeEvent<HTMLTextAreaElement>)=>change({...current.current,body:e.target.value})} disabled={working} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;change({...current.current});}} rows={22} placeholder="Markdown으로 작성하세요." spellCheck={false}/></label>
      <MediaPanel target={initial.entry} csrf={csrf} disabled={working||blocked.current||advanced!==null} version={saved.baseRevision} body={draft.body} fields={f} prepare={flush} onInsert={(name,alt)=>{
        const escaped=alt.replace(/[\\[\]]/g,'\\$&');change({...current.current,body:current.current.body+'\n\n!['+escaped+'](./'+name+')\n'});
      }} onCover={(name,alt)=>field('cover',{src:'./'+name,alt})} onOg={name=>seo('ogImage','./'+name)}/>
    </section><aside className="editor-meta" aria-label="콘텐츠 설정">
      <h2>콘텐츠 정보</h2>
      {initial.entry.type!=='pages'&&<>{input('Slug','slug','my-post')}{initial.entry.type==='posts'&&(taxonomy.data?<label>카테고리<select value={str(f.categoryId)} disabled={working} onChange={e=>field('categoryId',e.target.value)}><option value="">선택</option>{str(f.categoryId)&&!taxonomy.data.categories.some(c=>c.id===f.categoryId)&&<option value={str(f.categoryId)}>{str(f.categoryId)} (현재 원본)</option>}{taxonomy.data.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>:input('카테고리 ID','categoryId'))}{taxonomy.data?<fieldset className="taxonomy-tags"><legend>태그</legend>{[...taxonomy.data.tags,...(Array.isArray(f.tagIds)?f.tagIds.filter((id):id is string=>typeof id==='string'&&!taxonomy.data!.tags.some(t=>t.id===id)).map(id=>({id,name:id+' (현재 원본)',count:0})):[])].map(t=><label key={t.id} className="confirm-taxonomy"><input type="checkbox" disabled={working} checked={Array.isArray(f.tagIds)&&f.tagIds.includes(t.id)} onChange={e=>{const current=Array.isArray(f.tagIds)?f.tagIds.filter((x):x is string=>typeof x==='string'):[];field('tagIds',e.target.checked?[...new Set([...current,t.id])]:current.filter(x=>x!==t.id));}}/>{t.name}</label>)}</fieldset>:<ListField label="태그 ID (쉼표로 구분)" value={f.tagIds} onChange={v=>field('tagIds',v)} disabled={working}/>}</>}
      {initial.entry.type==='projects'&&<>{input('역할','role')}{input('시작 월','periodStart','2026-12',true)}{input('종료 월','periodEnd','2026-12',true)}<ListField label="기술 스택" value={f.stack} onChange={v=>field('stack',v)} disabled={working}/></>}
      <label>핵심 요약 <span className="meta">{str(f.summary).length}/400</span><textarea rows={4} value={str(f.summary)} onChange={e=>field('summary',e.target.value||undefined)} disabled={working}/></label>
      {initial.entry.type!=='pages'&&obj(f.cover).src!==undefined&&<button type="button" className="action-secondary" onClick={()=>field('cover',undefined)} disabled={working}>표지 이미지 해제</button>}
      <h2>SEO · GEO</h2>
      <label>검색 제목 <span className="meta">{str(seoFields.title).length}/120</span><input value={str(seoFields.title)} onChange={e=>seo('title',e.target.value)} disabled={working}/></label>
      <label>검색 설명 <span className="meta">{str(seoFields.description).length}/200</span><textarea rows={3} value={str(seoFields.description)} onChange={e=>seo('description',e.target.value)} disabled={working}/></label>
      <label>OG 이미지 파일명<input value={str(seoFields.ogImage)} onChange={e=>seo('ogImage',e.target.value)} disabled={working}/></label>
      <label>Canonical URL<input value={str(seoFields.canonical)} onChange={e=>seo('canonical',e.target.value)} disabled={working}/></label>
      {initial.entry.type!=='pages'&&<ListField label="관련 글 ID (최대 3개)" value={f.relatedPosts} onChange={v=>field('relatedPosts',v)} disabled={working}/>}
      <div className="search-preview"><p className="meta">공유 제목·설명 예시</p><strong>{str(seoFields.title)||str(f.title)||'제목 필요'}</strong><p>{str(seoFields.description)||str(f.description)||'설명 필요'}</p></div>
      <h2>고급 메타데이터</h2><p className="meta">참고 자료, 기술 버전, 링크, 대표 이미지 등 기존 필드를 JSON으로 편집합니다.</p>
      {advanced===null?<button type="button" className="action-secondary" disabled={working} onClick={()=>{setAdvanced(JSON.stringify(current.current.frontmatter,null,2));advancedBase.current=JSON.stringify(current.current.frontmatter);advancedRef.current=true;}}>메타데이터 편집</button>:<><label>Frontmatter JSON<textarea className="json-field" rows={14} value={advanced} onChange={e=>{setAdvanced(e.target.value);setAdvancedError('');}}/></label>{advancedError&&<p role="alert">{advancedError}</p>}<div className="controls"><button className="action-secondary" type="button" onClick={()=>{advancedRef.current=false;setAdvanced(null);setAdvancedError('');}}>취소</button><button type="button" className="action" onClick={()=>{try{const value:unknown=JSON.parse(advanced);const next=obj(value);if(JSON.stringify(current.current.frontmatter)!==advancedBase.current||next.id!==initial.entry.id||next.status!==current.current.frontmatter.status)throw new Error();change({...current.current,frontmatter:next});advancedRef.current=false;setAdvanced(null);setAdvancedError('');}catch{setAdvancedError('JSON 형식, 불변 ID·상태 또는 편집 중 변경된 항목을 확인하세요. 필요하면 취소 후 다시 여세요.');}}}>적용</button></div></>}
    </aside></div>
  </main>;
}
export function ContentWorkspace({csrf,onLogout,busyLogout}:{csrf:string;onLogout:()=>void;busyLogout:boolean}){
  const [kind,setKind]=useState<Kind>('posts'),[items,setItems]=useState<Item[]>([]),[gitStatus,setGitStatus]=useState<GitStatus>('not-configured'),[loading,setLoading]=useState(true),[message,setMessage]=useState(''),[detail,setDetail]=useState<Detail|null>(null),[query,setQuery]=useState(''),[filter,setFilter]=useState(''),[category,setCategory]=useState(''),[tag,setTag]=useState(''),[sort,setSort]=useState('recent'),[creating,setCreating]=useState(false),[newId,setNewId]=useState('');
  const [section,setSection]=useState<'dashboard'|'content'|'taxonomy'>('dashboard');
  const sequence=useRef(0);
  async function load(type:Kind){
    const seq=++sequence.current;setLoading(true);setMessage('');setItems([]);
    try{const r=await api<{items:Item[];gitStatus:GitStatus}>(route(type),csrf);if(sequence.current===seq){setItems(r.items);setGitStatus(r.gitStatus);}}
    catch(e){if(sequence.current===seq)setMessage(errorMessage(e));}
    finally{if(sequence.current===seq)setLoading(false);}
  }
  useEffect(()=>{if(section==='content')void load(kind);return()=>{sequence.current++;};},[kind,csrf,section]);
  async function open(id:string){setLoading(true);setMessage('');try{setDetail(await api<Detail>(route(kind,id),csrf));}catch(e){setMessage(errorMessage(e));}finally{setLoading(false);}}
  async function create(){setLoading(true);setMessage('');try{const entry=await api<Entry>(route(kind),csrf,'POST',{id:kind==='pages'?'about':newId.trim()});setCreating(false);setNewId('');setDetail({entry,dirty:true,gitStatus,remoteChanged:false});}catch(e){setMessage(errorMessage(e));}finally{setLoading(false);}}
  const visible=items.filter(e=>(!query||str(e.frontmatter.title).toLowerCase().includes(query.toLowerCase())||e.id.includes(query.toLowerCase()))&&(!filter||e.frontmatter.status===filter)&&(!category||e.frontmatter.categoryId===category)&&(!tag||Array.isArray(e.frontmatter.tagIds)&&e.frontmatter.tagIds.includes(tag))).sort((a,b)=>sort==='title'?str(a.frontmatter.title).localeCompare(str(b.frontmatter.title),'ko'):(b.updatedAt||Date.parse(str(b.frontmatter.updatedAt)||str(b.frontmatter.createdAt))||0)-(a.updatedAt||Date.parse(str(a.frontmatter.updatedAt)||str(a.frontmatter.createdAt))||0));
  if(detail)return <Editor key={detail.entry.type+'/'+detail.entry.id} initial={detail} csrf={csrf} onClose={()=>{setDetail(null);void load(kind);}} onLogout={onLogout} busyLogout={busyLogout}/>;
  return <main className="workspace"><header className="workspace-header"><div><p className="eyebrow">해 뜰 때까지 / 관리자</p><h1>{section==='dashboard'?'대시보드':section==='taxonomy'?'분류 관리':'콘텐츠'}</h1>{section==='content'&&<p className="meta">{gitStatus==='connected'?'비공개 Git 연결됨':gitStatus==='unavailable'?'Git 원본 연결 오류 · 로컬 편집본 표시':'Git 연결 미설정 · 로컬 편집본 표시'}</p>}</div><div className="controls"><button className="action-secondary" disabled={busyLogout} onClick={onLogout}>로그아웃</button></div></header>
    <nav className="tabs overview-nav" aria-label="관리자 메뉴">{([['dashboard','대시보드'],['content','콘텐츠'],['taxonomy','분류 관리']] as const).map(([id,label])=><button key={id} aria-current={id===section?'page':undefined} type="button" onClick={()=>setSection(id)}>{label}</button>)}</nav>
    {section==='dashboard'?<Dashboard csrf={csrf} openContent={()=>setSection('content')} openTaxonomy={()=>setSection('taxonomy')}/>:section==='taxonomy'?<TaxonomyWorkspace csrf={csrf}/>:<>
    <PublicationJobs csrf={csrf}/>
    <nav className="tabs" aria-label="콘텐츠 유형">{(Object.keys(kinds) as Kind[]).map(type=><button key={type} aria-current={kind===type?'page':undefined} type="button" disabled={loading} onClick={()=>{setKind(type);setCategory('');setTag('');setCreating(false);}}>{kinds[type]}</button>)}</nav>
    <div className="filters"><label>제목 검색<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="제목 또는 ID"/></label><label>상태<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">전체</option><option value="draft">초안</option><option value="published">발행 의도</option><option value="archived">보관</option></select></label>{kind==='posts'&&<label>분류<input value={category} onChange={e=>setCategory(e.target.value)} placeholder="카테고리 ID"/></label>}{kind!=='pages'&&<label>태그<input value={tag} onChange={e=>setTag(e.target.value)} placeholder="태그 ID"/></label>}<label>정렬<select value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">최근 수정</option><option value="title">제목</option></select></label><button className="action" disabled={loading} onClick={()=>setCreating(true)}>새 {kinds[kind]}</button></div>
    {creating&&<section className="notice"><h2>새 {kinds[kind]}</h2>{kind!=='pages'&&<label>콘텐츠 ID<input value={newId} onChange={e=>setNewId(e.target.value)} placeholder="영문 소문자, 숫자, 하이픈"/></label>}<div className="controls"><button className="action-secondary" onClick={()=>setCreating(false)}>취소</button><button className="action" disabled={loading} onClick={()=>{void create();}}>작성 시작</button></div></section>}
    {message&&<p role="alert" className="notice">{message} <button className="action-secondary" type="button" onClick={()=>{void load(kind);}}>다시 불러오기</button></p>}
    {loading?<p role="status">불러오는 중…</p>:visible.length===0?<p className="empty">표시할 콘텐츠가 없습니다.</p>:<ul className="entries">{visible.map(item=><li key={item.id}><div><h2>{str(item.frontmatter.title)||'제목 없음'}</h2><p className="meta">{item.id} · {str(item.frontmatter.status)} · {item.dirty?'임시저장본':'원본'}</p></div><div className="controls">{publicUrl(item)&&<a href={publicUrl(item)!} target="_blank" rel="noopener noreferrer" className="meta">공개 주소 확인</a>}<button className="action-secondary" onClick={()=>{void open(item.id);}}>편집</button></div></li>)}</ul>}
    </>}
  </main>;
}
