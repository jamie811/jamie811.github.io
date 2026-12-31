import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { ContentError, isRecord, parseSource, validId, schemaFields } from './content-model.ts';
import type { ContentType } from './content-model.ts';
import type { TaxonomyKind } from './taxonomy-model.ts';
import { targetText } from './publication-actions.ts';
import type { PublicationAction } from './content-git.ts';
import type { PublicationActions, PublishTarget, Run, RunJob } from './publication-actions.ts';
import type { PublicObserver } from './public-status.ts';
import { ContentService } from './content-service.ts';

type Status='queued'|'running'|'succeeded'|'failed'|'cancelled';
type Row={id:string;targets_json:string;revision:string;status:Status;stage:string;attempts:number;run_id:string|null;public_commit:string|null;error_code:string|null;created_at:number;updated_at:number};
export type PublicationJob={id:string;target:PublishTarget;revision:string;status:Status;stage:string;attempts:number;runId:string|null;publicCommit:string|null;errorCode:string|null;createdAt:number;updatedAt:number};
const sha=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s);
const mapped={posts:'post',projects:'project',pages:'page'} as const;
const folders={post:'posts',project:'projects',page:'pages',taxonomy:'taxonomy'} as const;
const waiting=5*60_000;
const maxAttempts=3;
const active=(s:Status)=>s==='queued'||s==='running';
const busy=()=>new ContentError('PUBLICATION_BUSY','이 콘텐츠의 발행 작업이 진행 중입니다.',409);
const missing=()=>new ContentError('ACTIONS_NOT_CONFIGURED','콘텐츠 GitHub App 연결과 Actions 권한을 확인하세요.',503);
function job(row:Row):PublicationJob{
  const targets:unknown=JSON.parse(row.targets_json);
  if(!Array.isArray(targets)||targets.length!==1||!isRecord(targets[0]))throw Error('Invalid job');
  const t=targets[0];
  if(!['post','project','page','taxonomy'].includes(String(t.type))||!['publish','unpublish'].includes(String(t.action))||!sha(t.sourceBlob)||!sha(row.revision)||!uuid(row.id))throw Error('Invalid job');
  const target=t as PublishTarget;
  if(target.type==='taxonomy'){
    if(!['categories','tags'].includes(target.id)||target.action!=='publish'||!Array.isArray(target.members)||target.members.length>19||new Set(target.members.map(m=>m.type+'/'+m.id)).size!==target.members.length||target.members.some(m=>!isRecord(m)||!['post','project'].includes(m.type)||!validId(m.type==='post'?'posts':'projects',m.id)||!sha(m.sourceBlob))||targetText(target).length>180)throw Error('Invalid taxonomy target');
  }else if(!validId(folders[target.type],target.id)||target.id.length>80||(target.type==='page'&&target.action==='unpublish')||target.members!==undefined)throw Error('Invalid target');
  return {id:row.id,target,revision:row.revision,status:row.status,stage:row.stage,attempts:row.attempts,runId:row.run_id,publicCommit:row.public_commit,errorCode:row.error_code,createdAt:row.created_at,updatedAt:row.updated_at};
}
function phase(jobs:RunJob[]){
  const pending=jobs.filter(j=>j.status==='in_progress'||j.status==='queued');
  if(pending.some(j=>j.name.endsWith('공개 확인')))return 'confirming';
  if(pending.some(j=>j.name.endsWith('공개 저장소에 반영')))return 'applying';
  if(pending.some(j=>j.name.endsWith('사이트 빌드')))return 'building';
  if(pending.some(j=>j.name.endsWith('원본 검사')))return 'validating';
  return 'workflow-running';
}
function confirmJob(jobs:RunJob[]){return jobs.find(j=>j.name==='공개 확인'||j.name.endsWith(' / 공개 확인'));}
export class PublicationService{
  readonly db:DatabaseSync;readonly content:ContentService;readonly actions:PublicationActions|undefined;readonly observe:PublicObserver;readonly now:()=>number;
  private creating=new Set<string>();private ticking=false;
  constructor(content:ContentService,actions:PublicationActions|undefined,observe:PublicObserver,now=Date.now){this.content=content;this.db=content.db;this.actions=actions;this.observe=observe;this.now=now;}
  get(id:string){
    if(!uuid(id))throw new ContentError('NOT_FOUND','작업이 없습니다.',404);
    const r=this.db.prepare("SELECT * FROM jobs WHERE id=? AND kind IN ('publication','taxonomy-publication')").get(id);if(!r)throw new ContentError('NOT_FOUND','작업이 없습니다.',404);
    return job(r as Row);
  }
  list(type?:ContentType,id?:string){
    // Include active jobs even if an old job is outside the recent history.
    const order=" ORDER BY CASE WHEN status IN ('queued','running') THEN 0 ELSE 1 END, created_at DESC LIMIT 100";
    const base="SELECT * FROM jobs WHERE kind IN ('publication','taxonomy-publication')";
    const rows=(type&&id?this.db.prepare(base+" AND json_extract(targets_json,'$[0].type')=? AND json_extract(targets_json,'$[0].id')=?"+order).all(mapped[type],id):this.db.prepare(base+order).all()) as Row[];
    return rows.map(job);
  }
  private activeJobs(){return (this.db.prepare("SELECT * FROM jobs WHERE kind IN ('publication','taxonomy-publication') AND status IN ('queued','running') ORDER BY created_at").all() as Row[]).map(job);}
  hasActive(){return this.creating.size>0||this.activeJobs().length>0;}
  private guard(type:ContentType|'taxonomy',id:string){
    const key=type+'/'+id;
    const jobs=this.activeJobs();
    if(this.content.taxonomyBusy||this.creating.has(key)||[...this.creating].some(k=>k.startsWith('taxonomy/'))||jobs.some(j=>j.target.type==='taxonomy'||type==='taxonomy'||(j.target.type===mapped[type]&&j.target.id===id))||(type==='taxonomy'&&this.creating.size>0))throw busy();
    if(jobs.length+this.creating.size>=10)throw new ContentError('PUBLICATION_LIMIT','대기 중인 작업이 너무 많습니다.',409);
    this.creating.add(key);return key;
  }
  private insert(target:PublishTarget,revision:string){
    const now=this.now(),id=randomUUID();
    this.db.prepare("INSERT INTO jobs(id,kind,targets_json,revision,status,stage,attempts,created_at,updated_at) VALUES (?,?,?,?,'queued','ready',0,?,?)").run(id,target.type==='taxonomy'?'taxonomy-publication':'publication',JSON.stringify([target]),revision,now,now);
    return this.get(id);
  }
  async checkTaxonomy(){
    if(!this.actions)throw missing();
    if(this.hasActive())throw busy();
    await this.actions.check();
    if(this.hasActive())throw busy();
  }
  queueTaxonomy(target:PublishTarget,revision:string){return this.insert(target,revision);}
  private audit(actor:string,action:string,target:PublishTarget,result:string,revision:string){
    if(target.type==='taxonomy')this.db.prepare('INSERT INTO audit_events(actor_id,action,target,revision,result,created_at) VALUES (?,?,?,?,?,?)').run(actor,action,'taxonomy/'+target.id,revision,result,this.now());
    else this.content.audit(actor,action,folders[target.type],target.id,result,revision);
  }
  private async exactPublic(job:PublicationJob){
    const actual=await this.observe(job.target);
    if(job.target.type==='taxonomy'&&job.target.members?.length){
      const members=await Promise.all(job.target.members.map(m=>this.observe(m)));
      if(members.some(m=>m.state!=='live'||m.sourceRevision!==job.revision||m.releaseCommit!==actual.releaseCommit))return {...actual,state:'unknown' as const};
    }
    return actual;
  }
  async start(type:ContentType,id:string,input:unknown,actor:string){
    if(!this.actions)throw missing();
    if(!validId(type,id)||id.length>80||!isRecord(input)||(input.action!=='publish'&&input.action!=='unpublish')||input.confirmed!==true)throw new ContentError('INVALID_REQUEST','발행 대상과 확인 내용을 선택하세요.',400);
    const action=input.action as PublicationAction;
    if(type==='pages'&&action==='unpublish')throw new ContentError('INVALID_STATUS','소개 페이지는 비공개로 전환할 수 없습니다.',422);
    const key=this.guard(type,id);
    try{
      // Fail before changing source intent if the installation cannot access Actions.
      await this.actions.check();
      const {entry,revision,sourceBlob}=await this.content.preparePublication(type,id,input,action,actor);
      const fields=schemaFields(type,entry.frontmatter);
      const target:PublishTarget={type:mapped[type],id,action,sourceBlob,...('slug' in fields?{slug:fields.slug,previousSlugs:fields.previousSlugs}:{})};
      if(action==='unpublish'){
        // Preserve the deployed slug (even if the saved source has a different one) for later manual confirmation.
        const live=await this.observe(target);
        target.withdrawPathKnown=live.state==='not-live'||(live.state==='live'&&!!live.slug);
        if(live.slug&&live.slug!==target.slug)target.previousSlugs=[...new Set([live.slug,...(target.previousSlugs??[])])];
      }
      const prior=this.list(type,id).find(j=>j.revision===revision&&j.target.action===action&&j.target.sourceBlob===sourceBlob&&j.status==='succeeded');
      if(prior)return {entry,job:prior};
      const queued=this.insert(target,revision);
      this.content.audit(actor,'publication-request',type,id,'queued',revision);
      return {entry,job:queued};
    }finally{this.creating.delete(key);}
  }
  private update(id:string,status:Status,stage:string,error:string|null=null,runId?:string,publicCommit?:string){
    this.db.prepare('UPDATE jobs SET status=?,stage=?,error_code=?,run_id=COALESCE(?,run_id),public_commit=COALESCE(?,public_commit),updated_at=? WHERE id=?').run(status,stage,error,runId??null,publicCommit??null,this.now(),id);
  }
  private async track(j:PublicationJob,run:Run){
    const actions=this.actions!;
    const status=run.status==='completed'?'running':run.status==='queued'||run.status==='requested'||run.status==='waiting'?'queued':'running';
    // Record the run ID before any additional network call.
    if(j.runId!==run.id)this.update(j.id,status,'workflow-found',null,run.id);
    const jobs=await actions.jobs(run.id);
    const confirmation=confirmJob(jobs);
    if(run.status!=='completed'){this.update(j.id,status,status==='queued'?'workflow-queued':phase(jobs),null,run.id);return;}
    if(run.conclusion==='success'&&confirmation?.status==='completed'&&confirmation.conclusion==='success'){
      // The trusted private workflow's confirm job checks release.json, ancestry and HTTP pages.
      const actual=await this.exactPublic(j);
      const commit=actual.sourceRevision===j.revision&&actual.state===(j.target.action==='publish'?'live':'not-live')?actual.releaseCommit:undefined;
      this.update(j.id,'succeeded','verified',null,run.id,commit);
      return;
    }
    const siteCheck=confirmation?.steps.find(s=>s.name.startsWith('사이트에서 확인'));
    const applied=confirmation?.steps.some(s=>s.name==='반영 결과 확인'&&s.conclusion==='success');
    if(applied||(siteCheck&&(siteCheck.conclusion==='failure'||siteCheck.conclusion==='cancelled'))||run.conclusion==='success'){
      this.update(j.id,'failed','confirm-needed','PUBLIC_CONFIRM_NEEDED',run.id);return;
    }
    const cancelled=run.conclusion==='cancelled';
    this.update(j.id,cancelled?'cancelled':'failed',cancelled?'cancelled':'workflow-failed',cancelled?'WORKFLOW_CANCELLED':'WORKFLOW_FAILED',run.id);
  }
  private async process(j:PublicationJob){
    if(!this.actions)return;
    try{
      if(j.runId){await this.track(j,await this.actions.get(j.target,j.id,j.runId));return;}
      const found=await this.actions.find(j.target,j.id,j.createdAt);
      if(found){
        if(active(this.get(j.id).status))await this.track(j,found);
        return;
      }
      if(j.stage==='ready'){
        // Durable claim before the only automatic dispatch. Crash/timeout is reconciled, never blindly repeated.
        const changed=this.db.prepare("UPDATE jobs SET stage='dispatching',attempts=attempts+1,updated_at=? WHERE id=? AND status='queued' AND stage='ready' AND attempts<?").run(this.now(),j.id,maxAttempts);
        if(changed.changes!==1)return;
        const result=await this.actions.dispatch(j.target,j.revision,j.id);
        if(result==='rejected')this.update(j.id,'failed','dispatch-rejected','DISPATCH_REJECTED');
        else this.update(j.id,'queued',result==='accepted'?'awaiting-run':'dispatch-unknown');
      }else if(j.updatedAt+waiting<=this.now()){
        this.update(j.id,'failed','dispatch-unknown','DISPATCH_UNCERTAIN');
      }
    }catch(e){
      // A lookup failure is not a negative lookup and must never cause another dispatch.
      const code=e instanceof ContentError&&e.code==='DUPLICATE_RUN'?'DUPLICATE_RUN':'ACTIONS_LOOKUP';
      this.db.prepare("UPDATE jobs SET error_code=? WHERE id=? AND status IN ('queued','running')").run(code,j.id);
    }
  }
  async tick(){
    if(this.ticking||!this.actions)return;
    this.ticking=true;
    try{await Promise.allSettled(this.activeJobs().slice(0,10).map(j=>this.process(j)));}
    finally{this.ticking=false;}
  }
  cancel(id:string,actor:string){
    const j=this.get(id);
    const changed=this.db.prepare("UPDATE jobs SET status='cancelled',stage='cancelled',error_code='LOCAL_CANCELLED',updated_at=? WHERE id=? AND status='queued' AND stage='ready' AND attempts=0").run(this.now(),id);
    if(changed.changes!==1)throw new ContentError('CANNOT_CANCEL','아직 호출하지 않은 작업만 취소할 수 있습니다. 실행 중인 발행을 중단하지 않습니다.',409);
    this.audit(actor,'publication-cancel',j.target,'cancelled',j.revision);
    return this.get(id);
  }
  async retry(id:string,input:unknown,actor:string){
    if(!this.actions||!this.content.git)throw missing();
    if(!isRecord(input)||input.confirmed!==true)throw new ContentError('INVALID_REQUEST','재시도 확인이 필요합니다.',400);
    const previous=this.get(id),type=folders[previous.target.type],{target}=previous;
    if(!['failed','cancelled'].includes(previous.status)||previous.errorCode==='PUBLIC_CONFIRM_NEEDED')throw new ContentError('CANNOT_RETRY','실패 또는 취소 작업만 재시도하세요. 공개 확인 실패는 Pages 배포만 재시도합니다.',409);
    const key=this.guard(type,target.id);
    try{
      await this.actions.check();
      if(target.type==='taxonomy'){
        const snapshot=await this.content.git.taxonomySnapshot?.();
        if(!snapshot||snapshot.head!==previous.revision||snapshot.revisions[target.id as TaxonomyKind]!==target.sourceBlob||(target.members??[]).some(m=>!snapshot.entries.some(e=>e.type===folders[m.type]&&e.id===m.id&&e.revision===m.sourceBlob)))throw new ContentError('SOURCE_CHANGED','분류 또는 관련 원본이 바뀌었습니다. 새 미리보기를 확인하세요.',409);
      }else{
        const contentType=folders[target.type],remote=await this.content.git.get(contentType,target.id);
        const expected=target.action==='publish'?'published':'archived';
        if(!remote||remote.revision!==target.sourceBlob||parseSource(contentType,target.id,remote.source).frontmatter.status!==expected)throw new ContentError('SOURCE_CHANGED','원본이 바뀌었습니다. 최신 원본을 확인하고 새 발행을 요청하세요.',409);
      }
      if(previous.errorCode==='DISPATCH_UNCERTAIN'||previous.errorCode==='DISPATCH_REJECTED'){
        const existing=await this.actions.find(target,id,previous.createdAt);
        if(existing){await this.track(previous,existing);return this.get(id);}
        if(previous.attempts>=maxAttempts)throw new ContentError('RETRY_LIMIT','호출 재시도 한도를 초과했습니다. Actions 확인 후 새 요청을 진행하세요.',409);
        this.update(id,'queued','ready');
        return this.get(id);
      }
      // A terminal, identified workflow can get a new job ID, but retains the approved commit.
      if(previous.runId){
        const actual=await this.actions.get(target,id,previous.runId);
        if(actual.status!=='completed'||actual.conclusion==='success'){await this.track(previous,actual);return this.get(id);}
      }
      const next=this.insert(target,previous.revision);
      this.audit(actor,'publication-retry',target,'queued',next.revision);
      return next;
    }finally{this.creating.delete(key);}
  }
  async recheck(id:string,actor:string){
    const j=this.get(id);
    if(j.status!=='failed'||j.errorCode!=='PUBLIC_CONFIRM_NEEDED')throw new ContentError('INVALID_REQUEST','공개 확인 대기 작업이 아닙니다.',409);
    const verified=await this.exactPublic(j);
    // On a manual Pages-only retry require the exact recorded source revision, never just a 200.
    if((j.target.action==='publish'||j.target.withdrawPathKnown===true)&&verified.sourceRevision===j.revision&&verified.releaseCommit&&verified.state===(j.target.action==='publish'?'live':'not-live')){
      this.update(id,'succeeded','verified',null,undefined,verified.releaseCommit);
      this.audit(actor,'publication-recheck',j.target,'ok',j.revision);
    }
    return {job:this.get(id),publicState:verified};
  }
  async status(type:ContentType,id:string){
    const {entry}=await this.content.detail(type,id);
    const target={type:mapped[type],id,slug:typeof entry.frontmatter.slug==='string'?entry.frontmatter.slug:undefined,previousSlugs:Array.isArray(entry.frontmatter.previousSlugs)?entry.frontmatter.previousSlugs.filter((v):v is string=>typeof v==='string').slice(0,20):[]};
    return {configured:!!this.actions,jobs:this.list(type,id),publicState:await this.observe(target)};
  }
}
