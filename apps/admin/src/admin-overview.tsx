import { useCallback, useEffect, useState } from 'react';
import { PublicationJobs } from './publication-panel';
type Kind='categories'|'tags';
export type TaxItem={id:string;name:string;description?:string;count:number};
export type Taxonomy={categories:TaxItem[];tags:TaxItem[];head:string};
type Operation='create'|'rename'|'merge'|'delete'|'publish';
type Change={kind:Kind;operation:Operation;id:string;name?:string;description?:string;replacement?:string};
type Impact={type:string;id:string;title:string;status?:string};
type Preview={previewId:string;targets:string;affected:Impact[];blockers:Impact[];items:TaxItem[]};
const actions:Record<Operation,string>={create:'생성',rename:'이름·설명 변경',merge:'병합',delete:'삭제',publish:'현재 분류 발행'};
const dt=(value:string|number)=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
const messages:Record<string,string>={'draft-save':'임시저장','git-save':'Git 저장','reviewed-rebase':'원본 비교','publication-source':'발행 원본 저장','publication-request':'발행 요청','publication-cancel':'요청 취소','publication-retry':'발행 재시도','publication-recheck':'공개 재확인','taxonomy-create':'분류 생성','taxonomy-rename':'분류 수정','taxonomy-merge':'분류 병합','taxonomy-delete':'분류 삭제','taxonomy-publish':'분류 발행'};
async function request<T>(url:string,csrf:string,body?:unknown):Promise<T>{
  const r=await fetch(url,{method:body===undefined?'GET':'POST',cache:'no-store',credentials:'same-origin',headers:{'X-CSRF-Token':csrf,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(90000)});
  const result=await r.json() as T&{message?:string};
  if(!r.ok)throw Error(result.message??'요청을 처리하지 못했습니다.');
  return result;
}
export function useTaxonomy(csrf:string,enabled=true){
  const [data,setData]=useState<Taxonomy|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  const load=useCallback(async()=>{setLoading(true);try{setData(await request<Taxonomy>('/api/taxonomy',csrf));setError('');}catch(e){setError(e instanceof Error?e.message:'분류를 불러오지 못했습니다.');}finally{setLoading(false);}},[csrf]);
  useEffect(()=>{if(enabled)void load();},[enabled,load]);
  return {data,error,loading,load};
}
type Overview={counts:{draft:number;published:number;archived:number;dirty:number};complete:boolean;published:{posts:number;projects:number}|null;backup:{lastSuccess:string|null;result:string;attemptAt:string}|null;jobs:{active:number;failed:number};activity:{action:string;target:string|null;result:string;createdAt:number}[]};
export function Dashboard({csrf,openContent,openTaxonomy}:{csrf:string;openContent:()=>void;openTaxonomy:()=>void}){
  const [data,setData]=useState<Overview|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const load=useCallback(async()=>{setBusy(true);try{setData(await request<Overview>('/api/dashboard',csrf));setError('');}catch(e){setError(e instanceof Error?e.message:'대시보드를 불러오지 못했습니다.');}finally{setBusy(false);}},[csrf]);
  useEffect(()=>{void load();},[load]);
  return <section aria-label="대시보드"><div className="controls overview-head"><div className="controls"><button className="action" onClick={openContent}>콘텐츠 관리</button><button className="action-secondary" onClick={openTaxonomy}>분류 관리</button></div><button className="action-secondary" disabled={busy} onClick={()=>void load()}>새로고침</button></div>
    {error&&<p className="notice" role="alert">{error}</p>}
    {!data?<p role="status">{busy?'운영 상태 불러오는 중…':'운영 상태 확인 필요'}</p>:<>
      {!data.complete&&<p className="notice">Git 원본을 모두 조회하지 못했습니다. 콘텐츠 수는 로컬 편집본 기준의 일부 값입니다.</p>}
      <div className="overview-grid">
        {[[ '초안',data.counts.draft ],['실제 공개 글',data.published?.posts??'확인 필요'],['실제 공개 프로젝트',data.published?.projects??'확인 필요'],['보관',data.counts.archived],['Git 미저장',data.counts.dirty],['진행 중 작업',data.jobs.active],['실패 작업',data.jobs.failed]].map(([label,value])=><section className="overview-stat" key={label}><span className="meta">{label}</span><strong>{value}</strong></section>)}
        <section className="overview-stat"><span className="meta">Git 발행 의도</span><strong>{data.counts.published}</strong><span className="meta">실제 공개와 별개</span></section>
      </div>
      <section className="overview-section"><h2>마지막 로컬 백업</h2><p>{data.backup?.lastSuccess?dt(data.backup.lastSuccess):'성공 기록 확인 필요'}</p><p className="meta">{data.backup?('최근 시도 '+dt(data.backup.attemptAt)+' · '+(data.backup.result==='ok'?'성공':'실패')):'백업 상태 파일을 확인하지 못했습니다.'}</p><p className="meta">외부 저장소 및 자동 백업 활성화 여부는 이 화면에서 확인할 수 없습니다.</p></section>
      <PublicationJobs csrf={csrf}/>
      <section className="overview-section"><h2>최근 활동</h2>{data.activity.length?<ul className="entries">{data.activity.map((item,i)=><li key={i}><div><strong>{messages[item.action]??item.action}</strong><p className="meta">{item.target??'—'} · {item.result}</p></div><time className="meta">{dt(item.createdAt)}</time></li>)}</ul>:<p className="meta">최근 활동 없음</p>}</section>
    </>}
  </section>;
}
export function TaxonomyWorkspace({csrf}:{csrf:string}){
  const {data,error,loading,load}=useTaxonomy(csrf);
  const [kind,setKind]=useState<Kind>('categories'),[change,setChange]=useState<Change|null>(null),[preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[confirmed,setConfirmed]=useState(false);
  const items=data?.[kind]??[];
  function begin(operation:Operation,item?:TaxItem){
    setChange({kind,operation,id:item?.id??(operation==='publish'?kind:''),name:item?.name??'',description:item?.description??''});setPreview(null);setConfirmed(false);setNotice('');
  }
  function edit(patch:Partial<Change>){setChange(c=>c?{...c,...patch}:null);setPreview(null);setConfirmed(false);}
  async function review(){
    if(!change||busy)return;
    setBusy(true);setNotice('');setPreview(null);setConfirmed(false);
    try{setPreview(await request<Preview>('/api/taxonomy/changes/preview',csrf,change));}catch(e){setNotice(e instanceof Error?e.message:'미리보기를 확인하세요.');}finally{setBusy(false);}
  }
  async function apply(){
    if(!change||!preview||!confirmed||busy||preview.blockers.length)return;
    setBusy(true);setNotice('');
    try{await request('/api/taxonomy/changes',csrf,{...change,previewId:preview.previewId,confirmed:true});setChange(null);setPreview(null);setConfirmed(false);setNotice('Git 원본 저장 및 발행 작업 등록 완료. 실제 공개 여부는 발행 작업에서 확인하세요.');await load();}
    catch(e){setNotice(e instanceof Error?e.message:'저장 결과를 확인하세요.');setPreview(null);setConfirmed(false);await load();}finally{setBusy(false);}
  }
  return <section aria-label="분류 관리">
    <div className="controls overview-head"><div className="tabs" aria-label="분류 종류">{(['categories','tags'] as const).map(k=><button key={k} aria-current={k===kind?'page':undefined} disabled={busy} onClick={()=>{setKind(k);setChange(null);setPreview(null);setNotice('');}}>{k==='categories'?'카테고리':'태그'}</button>)}</div><div className="controls"><button className="action-secondary" disabled={loading||busy} onClick={()=>void load()}>새로고침</button><button className="action" disabled={!data||busy} onClick={()=>begin('create')}>새 {kind==='categories'?'카테고리':'태그'}</button><button className="action-secondary" disabled={!data||busy} onClick={()=>begin('publish')}>현재 분류 발행</button></div></div>
    {error&&<p className="notice" role="alert">{error}</p>}{notice&&<p className="notice" role="status">{notice}</p>}
    {change&&<section className="publication-panel" aria-label="분류 변경"><h2>{actions[change.operation]}</h2>
      {change.operation!=='publish'&&<label>ID<input value={change.id} disabled={busy||change.operation!=='create'} onChange={e=>edit({id:e.target.value})} placeholder="영문 소문자, 숫자, 하이픈"/></label>}
      {(change.operation==='create'||change.operation==='rename')&&<><label>이름<input value={change.name??''} onChange={e=>edit({name:e.target.value})} disabled={busy}/></label><label>설명<textarea value={change.description??''} onChange={e=>edit({description:e.target.value})} disabled={busy}/></label></>}
      {(change.operation==='merge'||change.operation==='delete')&&<label>대체 분류<select value={change.replacement??''} onChange={e=>edit({replacement:e.target.value||undefined})} disabled={busy}><option value="">없음 (미사용 삭제만 가능)</option>{items.filter(i=>i.id!==change.id).map(i=><option key={i.id} value={i.id}>{i.name} · {i.id}</option>)}</select></label>}
      <div className="controls"><button className="action-secondary" disabled={busy} onClick={()=>{setChange(null);setPreview(null);}}>취소</button><button className="action" disabled={busy} onClick={()=>void review()}>영향 미리보기</button></div>
      {preview&&<><h2>영향받는 Git 콘텐츠 ({preview.affected.length}건)</h2>{preview.affected.length===0?<p className="meta">영향받는 기존 Git 콘텐츠 없음</p>:<ul className="entries">{preview.affected.map(i=><li key={i.type+'/'+i.id}><div><strong>{i.title}</strong><p className="meta">{i.type}/{i.id} · {i.status}</p></div></li>)}</ul>}
        <details><summary>변경 후 분류 목록 ({preview.items.length}개)</summary><ul className="entries">{preview.items.map(i=><li key={i.id}><div><strong>{i.name}</strong><p className="meta">{i.id}{i.description?' · '+i.description:''}</p></div></li>)}</ul></details><p className="meta">공개 발행 대상: {preview.targets}</p><p className="meta">나열된 발행 대상은 현재 Git에 저장된 전체 버전이 공개됩니다. draft/archived 원본은 공개 대상에 포함하지 않습니다.</p>
        {preview.blockers.length>0?<p role="alert" className="notice">미저장·충돌 편집본 먼저 해결: {preview.blockers.map(i=>i.title+' ('+i.id+')').join(', ')}</p>:<label className="confirm-taxonomy"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>변경 범위와 공개 대상의 Git 버전을 확인했습니다.</label>}
        <button className="action" disabled={!confirmed||busy||!!preview.blockers.length} onClick={()=>void apply()}>Git 저장 및 발행 요청</button></>}
    </section>}
    {loading&&!data?<p role="status">분류 불러오는 중…</p>:<ul className="entries">{items.map(i=><li key={i.id}><div><h2>{i.name}</h2><p className="meta">{i.id} · Git 콘텐츠 {i.count}건</p>{i.description&&<p>{i.description}</p>}</div><div className="controls">{(['rename','merge','delete'] as const).map(op=><button key={op} className="action-secondary" disabled={busy} onClick={()=>begin(op,i)}>{actions[op]}</button>)}</div></li>)}</ul>}
    <PublicationJobs csrf={csrf}/>
  </section>;
}
