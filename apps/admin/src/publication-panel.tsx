import { useEffect, useState, useCallback } from 'react';
export type PublishAction='publish'|'unpublish';
type Kind='posts'|'projects'|'pages';
type Job={id:string;target:{type:string;id:string;action:PublishAction};revision:string;status:'queued'|'running'|'succeeded'|'failed'|'cancelled';stage:string;attempts:number;runId:string|null;errorCode:string|null;updatedAt:number};
type PublicState={state:'live'|'not-live'|'unknown';releaseCommit?:string;sourceRevision?:string;url?:string;reason?:string};
type State={jobs:Job[];configured:boolean;publicState?:PublicState};
const privateActions='https://github.com/jamie811/tech-blog-content/actions';
const pagesActions='https://github.com/jamie811/jamie811.github.io/actions/workflows/deploy-pages.yml';
const labels:Record<Job['status'],string>={queued:'대기',running:'실행 중',succeeded:'완료',failed:'실패',cancelled:'취소'};
const stages:Record<string,string>={ready:'원본 저장됨 · 호출 대기',dispatching:'Actions 호출 중', 'awaiting-run':'실행 확인 대기','dispatch-unknown':'호출 결과 확인 필요','dispatch-rejected':'호출 거부','workflow-found':'실행 조회 중','workflow-queued':'Actions 대기','workflow-running':'Actions 실행 중',validating:'원본 검사',building:'전체 사이트 사전 빌드',applying:'공개 저장소 반영 중',confirming:'공개 저장소 반영 및 Pages 확인 중',verified:'실제 공개 상태 확인 완료','workflow-failed':'발행 실패',cancelled:'취소','confirm-needed':'공개 확인 필요'};
const errors:Record<string,string>={ACTIONS_LOOKUP:'Actions 조회가 지연됩니다. 자동 조회로 계속 확인합니다.',DUPLICATE_RUN:'같은 작업 번호의 여러 실행이 발견되었습니다. Actions에서 확인하세요.',DISPATCH_REJECTED:'Actions 호출이 거부되었습니다. App 권한 및 워크플로 설정을 확인하세요.',DISPATCH_UNCERTAIN:'실행을 찾지 못했습니다. Actions에서 실행 여부를 확인한 후에만 다시 요청하세요.',WORKFLOW_FAILED:'검사·빌드·반영 중 실패했습니다. Actions 로그에서 원인을 확인하세요.',WORKFLOW_CANCELLED:'GitHub에서 실행이 취소되었습니다.',LOCAL_CANCELLED:'Actions 호출 전에 취소했습니다. Git 원본 상태는 유지됩니다.',PUBLIC_CONFIRM_NEEDED:'공개 저장소 반영 이후 사이트를 확인하지 못했습니다. Pages 배포 상태를 확인하고 필요하면 배포만 다시 실행하세요.'};
const active=(j:Job)=>j.status==='queued'||j.status==='running';
const actionLabel=(a:PublishAction)=>a==='publish'?'발행':'비공개 전환';
async function get<T>(url:string,csrf:string,method='GET',data?:unknown):Promise<T>{
  const r=await fetch(url,{method,credentials:'same-origin',cache:'no-store',headers:{'X-CSRF-Token':csrf,...(data===undefined?{}:{'Content-Type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(25000)});
  const result=await r.json() as T&{message?:string};if(!r.ok)throw Error(result.message??'요청을 처리하지 못했습니다. 새로고침 후 확인하세요.');return result;
}
function Jobs({items,csrf,refresh,showTarget=false}:{items:Job[];csrf:string;refresh:()=>Promise<void>;showTarget?:boolean}){
  const [busy,setBusy]=useState<string|null>(null),[message,setMessage]=useState('');
  async function act(job:Job,operation:'retry'|'recheck'|'cancel'){
    if(busy)return;
    if(operation==='retry'&&!window.confirm(job.errorCode==='DISPATCH_UNCERTAIN'?'GitHub Actions에서 같은 작업의 실행이 없는지 확인했나요? 기존 고정 버전을 다시 요청합니다.':'기존에 승인한 Git 버전만 다시 요청할까요?'))return;
    if(operation==='cancel'&&!window.confirm('아직 호출하지 않은 작업을 취소할까요? Git 원본 상태는 그대로 유지됩니다.'))return;
    setBusy(job.id);setMessage('');
    try{const result=await get<{job?:Job;publicState?:PublicState}>('/api/publication/jobs/'+job.id+'/'+operation,csrf,'POST',{confirmed:true});if(operation==='recheck'&&result.job?.status!=='succeeded')setMessage('아직 지정한 버전의 공개 상태를 확인하지 못했습니다. Pages와 release.json을 확인하세요.');await refresh();}
    catch(e){setMessage(e instanceof Error?e.message:'작업 상태를 확인하세요.');}
    finally{setBusy(null);}
  }
  return <>{message&&<p className="notice" role="status">{message}</p>}{items.length===0?<p className="meta">발행 작업이 없습니다.</p>:<ul className="publication-jobs">{items.slice(0,12).map(j=><li key={j.id}><div><strong>{showTarget?j.target.id+' · ':''}{actionLabel(j.target.action)} · {j.errorCode==='PUBLIC_CONFIRM_NEEDED'?'공개 확인 필요':labels[j.status]}</strong><p className="meta">{stages[j.stage]??labels[j.status]} · {j.revision.slice(0,8)} · {new Date(j.updatedAt).toLocaleString('ko-KR')}</p>{j.errorCode&&<p className="meta">{errors[j.errorCode]??'Actions에서 상태를 확인하세요.'}</p>}{j.target.action==='unpublish'&&j.status!=='succeeded'&&<p className="meta">비공개 전환이 확인되기 전에는 아직 공개 중일 수 있습니다.</p>}</div><div className="controls">
    <a className="meta" href={j.runId&&/^[1-9][0-9]*$/.test(j.runId)?privateActions+'/runs/'+j.runId:privateActions} target="_blank" rel="noreferrer">Actions</a>
    {j.errorCode==='PUBLIC_CONFIRM_NEEDED'?<><a className="meta" href={pagesActions} target="_blank" rel="noreferrer">Pages 배포</a><button className="action-secondary" disabled={busy!==null} onClick={()=>void act(j,'recheck')}>공개 재확인</button></>:(j.status==='failed'||j.status==='cancelled')?<button className="action-secondary" disabled={busy!==null} onClick={()=>void act(j,'retry')}>재시도</button>:j.status==='queued'&&j.stage==='ready'&&j.attempts===0?<button className="action-secondary" disabled={busy!==null} onClick={()=>void act(j,'cancel')}>요청 취소</button>:null}
  </div></li>)}</ul>}</>;
}
export function PublicationPanel({type,id,version,csrf,disabled,request}:{type:Kind;id:string;version:number;csrf:string;disabled:boolean;request:(action:PublishAction)=>Promise<boolean>}){
  const [state,setState]=useState<State|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const load=useCallback(async()=>{try{setState(await get<State>('/api/publication/status/'+type+'/'+encodeURIComponent(id),csrf));setMessage('');}catch(e){setMessage(e instanceof Error?e.message:'공개 상태 확인 필요');}},[type,id,csrf]);
  useEffect(()=>{void load();const t=window.setInterval(()=>void load(),30000);return ()=>window.clearInterval(t);},[load,version]);
  async function submit(action:PublishAction){
    const wording=action==='publish'?'현재 Git에 저장된 원본 버전을 공개 블로그에 발행할까요?':'이 콘텐츠를 보관하고 공개 페이지를 제거할까요? 이전 공개 Git 이력과 검색 캐시는 남을 수 있습니다.';
    if(busy||!window.confirm(wording))return;
    setBusy(true);try{await request(action);await load();}finally{setBusy(false);}
  }
  const pub=state?.publicState,blocked=disabled||busy||!state?.configured||state.jobs.some(active);
  return <section className="publication-panel" aria-label="발행 관리"><div className="controls publication-heading"><h2>발행</h2><button type="button" className="action-secondary" disabled={busy} onClick={()=>void load()}>상태 새로고침</button></div>
    <div className="publication-state" aria-live="polite"><strong>{pub?.state==='live'?'현재 공개 중':pub?.state==='not-live'?'현재 비공개':'공개 상태 확인 필요'}</strong>{pub?.url&&<a className="meta" href={pub.url} target="_blank" rel="noreferrer">실제 공개 페이지</a>}{pub?.releaseCommit&&<span className="meta">배포 {pub.releaseCommit.slice(0,8)}</span>}{pub?.reason&&<span className="meta">{pub.reason}</span>}</div>
    <p className="meta">Git 저장과 실제 공개는 별개입니다. 저장한 버전을 승인한 뒤 Actions 검사·배포를 진행합니다.</p>{state&&!state.configured&&<p className="notice">콘텐츠 App의 Actions 연결을 설정하세요.</p>}{disabled&&<p className="meta">편집 중인 내용을 Git에 저장하고 충돌을 해결한 뒤 발행할 수 있습니다.</p>}{message&&<p className="notice" role="alert">{message}</p>}
    <div className="controls"><button className="action" disabled={blocked} onClick={()=>void submit('publish')}>발행 요청</button>{type!=='pages'&&<button className="action-secondary" disabled={blocked} onClick={()=>void submit('unpublish')}>비공개 전환·보관</button>}</div>
    <Jobs items={state?.jobs??[]} csrf={csrf} refresh={load}/>
  </section>;
}
export function PublicationJobs({csrf}:{csrf:string}){
  const [state,setState]=useState<State|null>(null),[message,setMessage]=useState('');
  const load=useCallback(async()=>{try{setState(await get<State>('/api/publication/jobs',csrf));setMessage('');}catch{setMessage('발행 작업 목록 확인 필요');}},[csrf]);
  useEffect(()=>{void load();const t=window.setInterval(()=>void load(),30000);return ()=>window.clearInterval(t);},[load]);
  return <section className="publication-panel" aria-label="최근 발행 작업"><div className="controls publication-heading"><h2>최근 발행 작업</h2><button type="button" className="action-secondary" onClick={()=>void load()}>새로고침</button></div>{message&&<p className="notice" role="status">{message}</p>}<Jobs items={state?.jobs??[]} csrf={csrf} refresh={load} showTarget/></section>;
}
