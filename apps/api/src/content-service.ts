import { MediaService, imageReferences } from './media.ts';
import type { DatabaseSync } from 'node:sqlite';
import { ContentError, types, isType, validId, validRevision, draftInput, isRecord, parseSource, serialize, blobRevision } from './content-model.ts';
import type { ContentType, Entry, Fields } from './content-model.ts';
import type { ContentGit, PublicationAction } from './content-git.ts';
type Row= {content_type:ContentType;content_id:string;body:string;frontmatter_json:string;base_revision:string|null;version:number;updated_at:number};
const entry=(r:Row):Entry=>({type:r.content_type,id:r.content_id,body:r.body,frontmatter:JSON.parse(r.frontmatter_json) as Fields,baseRevision:r.base_revision,version:r.version,updatedAt:r.updated_at});
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function validatedVersion(input:unknown):number {
  if(!isRecord(input)||typeof input.version!=='number'||!Number.isSafeInteger(input.version)||input.version<0)throw new ContentError('INVALID_VERSION','편집 버전이 필요합니다.',400);
  return input.version;
}
export function validateTarget(type:string,id?:string):ContentType {
  if(!isType(type)||(id!==undefined&&!validId(type,id)))throw new ContentError('INVALID_TARGET','지원하지 않는 콘텐츠입니다.',400);
  return type;
}
function dirty(e:Entry){
  try{return blobRevision(serialize(e.type,e.id,e.body,e.frontmatter))!==e.baseRevision;}catch{return true;}
}
export class ContentService {
  readonly db:DatabaseSync;
  readonly git:ContentGit|undefined;
  taxonomyBusy=false;
  readonly committing=new Set<string>();
  readonly transitioning=new Set<string>();
  readonly media:MediaService|undefined;
  constructor(db:DatabaseSync,git?:ContentGit,uploadsDirectory?:string){this.db=db;this.git=git;this.media=uploadsDirectory?new MediaService(db,uploadsDirectory,git):undefined;}
  row(type:ContentType,id:string){
    const r=this.db.prepare('SELECT * FROM drafts WHERE content_type=? AND content_id=?').get(type,id);
    return r?entry(r as Row):null;
  }
  audit(actor:string,action:string,type:ContentType,id:string,result:string,revision:string|null=null){
    this.db.prepare('INSERT INTO audit_events(actor_id,action,target,revision,result,created_at) VALUES (?,?,?,?,?,?)').run(actor,action,type+'/'+id,revision,result,Date.now());
  }
  async list(type:ContentType){
    const rows=this.db.prepare('SELECT * FROM drafts WHERE content_type=? ORDER BY updated_at DESC LIMIT 500').all(type).map(r=>entry(r as Row));
    const items=new Map(rows.map(e=>[e.id, e]));
    let gitStatus: 'connected'|'unavailable'|'not-configured'=this.git?'connected':'not-configured';
    if(this.git)try{
      for(const remote of await this.git.list(type)){
        if(!items.has(remote.id)){
          const parsed=parseSource(type,remote.id,remote.source);
          items.set(remote.id,{type,id:remote.id,...parsed,baseRevision:remote.revision,version:0,updatedAt:0});
        }
      }
    }catch{gitStatus='unavailable';}
    return {gitStatus,items:[...items.values()].map(e=>({id:e.id,type:e.type,frontmatter:e.frontmatter,version:e.version,updatedAt:e.updatedAt,baseRevision:e.baseRevision,dirty:e.version>0&&dirty(e)}))};
  }
  async detail(type:ContentType,id:string){
    const local=this.row(type,id);
    let remote: Awaited<ReturnType<ContentGit['get']>>=null;
    let gitStatus:'connected'|'unavailable'|'not-configured'=this.git?'connected':'not-configured';
    if(this.git)try{remote=await this.git.get(type,id);}catch{gitStatus='unavailable';}
    if(local)return {gitStatus,entry:local,dirty:dirty(local),remoteChanged:gitStatus==='connected'&&(remote?.revision??null)!==local.baseRevision};
    if(remote)return {gitStatus,entry:{type,id,...parseSource(type,id,remote.source),baseRevision:remote.revision,version:0,updatedAt:0},dirty:false,remoteChanged:false};
    throw new ContentError(gitStatus==='unavailable'?'GIT_UNAVAILABLE':'NOT_FOUND',gitStatus==='unavailable'?'Git 원본을 확인할 수 없습니다.':'콘텐츠가 없습니다.',gitStatus==='unavailable'?503:404);
  }
  async create(type:ContentType,input:unknown,actor:string){
    if(this.taxonomyBusy)throw new ContentError('TAXONOMY_BUSY','분류 변경 중입니다. 잠시 후 다시 시도하세요.',409);
    if(!isRecord(input)||!validId(type,input.id))throw new ContentError('INVALID_ID','ID를 확인하세요.',400);
    const id=input.id,now=Date.now();
    if(this.row(type,id))throw new ContentError('DRAFT_EXISTS','이미 편집본이 있습니다.',409);
    if(this.git){
      const remote=await this.git.get(type,id).catch(()=>null);
      if(remote)throw new ContentError('DRAFT_EXISTS','Git 원본이 이미 있습니다. 목록에서 열어 주세요.',409);
    }
    const frontmatter:Fields={id,status:'draft',title:'',description:'',createdAt:new Date(now).toISOString()};
    if(type!=='pages')Object.assign(frontmatter,{slug:id,tagIds:[],previousSlugs:[],featured:false});
    if(type==='posts')frontmatter.categoryId='';
    if(type==='projects')frontmatter.role='';
    return this.save(type,id,{body:'',frontmatter,baseRevision:null,version:0},actor);
  }
  save(type:ContentType,id:string,input:unknown,actor:string){
    if(this.taxonomyBusy)throw new ContentError('TAXONOMY_BUSY','분류 변경 중입니다. 잠시 후 다시 시도하세요.',409);
    if(this.transitioning.has(type+'/'+id))throw new ContentError('COMMIT_BUSY','발행용 원본을 고정하는 중입니다.',409);
    const version=validatedVersion(input),data=draftInput(type,id,input);
    if(!isRecord(input)||!validRevision(input.baseRevision))throw new ContentError('INVALID_REVISION','원본 버전을 확인하세요.',400);
    const base=input.baseRevision,now=Date.now();
    const existing=this.row(type,id);
    if(existing&&data.frontmatter.status!==existing.frontmatter.status)throw new ContentError('INVALID_STATUS','발행 상태는 발행 요청에서만 변경할 수 있습니다.',400);
    if(existing&&(existing.version===version||existing.version===version+1)&&existing.baseRevision===base&&existing.body===data.body&&same(existing.frontmatter,data.frontmatter))return existing;
    if(version===0&&!existing){
      this.db.prepare('INSERT INTO drafts VALUES (?,?,?,?,?,?,?)').run(type,id,data.body,JSON.stringify(data.frontmatter),base,1,now);
    }else{
      const result=this.db.prepare('UPDATE drafts SET body=?,frontmatter_json=?,version=version+1,updated_at=? WHERE content_type=? AND content_id=? AND version=? AND base_revision IS ?').run(data.body,JSON.stringify(data.frontmatter),now,type,id,version,base);
      if(result.changes!==1)throw new ContentError('DRAFT_CONFLICT','다른 탭의 편집본이 변경되었습니다.',409,this.row(type,id));
    }
    this.audit(actor,'draft-save',type,id,'ok');
    return this.row(type,id)!;
  }
  async commit(type:ContentType,id:string,input:unknown,actor:string){
    if(this.taxonomyBusy)throw new ContentError('TAXONOMY_BUSY','분류 변경 중입니다. 잠시 후 다시 시도하세요.',409);
    const version=validatedVersion(input);
    if(!isRecord(input)||!validRevision(input.baseRevision))throw new ContentError('INVALID_REVISION','원본 버전을 확인하세요.',400);
    const saved=this.row(type,id);
    if(!saved||saved.version!==version||saved.baseRevision!==input.baseRevision)throw new ContentError('DRAFT_CONFLICT','최신 편집본을 확인하세요.',409,saved);
    if(!this.git)throw new ContentError('GIT_NOT_CONFIGURED','Git 연결을 설정하세요. 임시저장본은 유지됩니다.',503);
    serialize(type,id,saved.body,saved.frontmatter);
    const key=type+'/'+id;
    if(this.committing.has(key))throw new ContentError('COMMIT_BUSY','이미 저장 중입니다.',409);
    this.committing.add(key);
    try{
      const names=imageReferences(saved.body,saved.frontmatter);
      const assets=this.media?.assets(type,id,names)??new Map<string,Buffer>();
      const result=await this.git.commit(type,id,saved.baseRevision,saved.body,saved.frontmatter,assets);
      this.media?.markCommitted(type,id,assets.keys());
      // Preserve a newer autosave that happened during Git I/O; only advance its origin.
      this.db.prepare('UPDATE drafts SET base_revision=?,version=version+1 WHERE content_type=? AND content_id=? AND base_revision IS ?').run(result.revision,type,id,saved.baseRevision);
      this.audit(actor,'git-save',type,id,'ok',result.commit);
      const current=this.row(type,id)!;
      return {...result,entry:current,dirty:dirty(current)};
    }catch(e){
      this.audit(actor,'git-save',type,id,'failed');
      throw e;
    }finally{this.committing.delete(key);}
  }
  // Only the explicit publication endpoint may change source status.
  async preparePublication(type:ContentType,id:string,input:unknown,action:PublicationAction,actor:string){
    if(this.taxonomyBusy)throw new ContentError('TAXONOMY_BUSY','분류 변경 중입니다. 잠시 후 다시 시도하세요.',409);
    const version=validatedVersion(input);
    if(!isRecord(input)||!validRevision(input.baseRevision)||input.baseRevision===null||!this.git)throw new ContentError('INVALID_REVISION','먼저 Git에 원본을 저장하세요.',400);
    if(action==='unpublish'&&type==='pages')throw new ContentError('INVALID_STATUS','소개 페이지는 사이트에 필수입니다.',422);
    const key=type+'/'+id;
    if(this.committing.has(key))throw new ContentError('COMMIT_BUSY','원본 저장 중입니다.',409);
    this.committing.add(key);this.transitioning.add(key);
    try{
      let saved=this.row(type,id);
      if(!saved||saved.version!==version||saved.baseRevision!==input.baseRevision)throw new ContentError('DRAFT_CONFLICT','최신 편집 내용을 Git에 저장한 뒤 요청하세요.',409,saved);
      const remote=await this.git.get(type,id);
      if(!remote||remote.revision!==saved.baseRevision)throw new ContentError('GIT_CONFLICT','Git 원본이 변경되었습니다. 새로 열거나 비교 후 저장하세요.',409,remote?{revision:remote.revision,...parseSource(type,id,remote.source)}:null);
      const parsed=parseSource(type,id,remote.source),desired=action==='publish'?'published':'archived';
      if(serialize(type,id,saved.body,saved.frontmatter)!==serialize(type,id,parsed.body,parsed.frontmatter))throw new ContentError('DRAFT_CONFLICT','편집 내용을 Git에 저장한 뒤 발행하세요.',409,saved);
      let revision=remote.head,sourceBlob=remote.revision;
      if(parsed.frontmatter.status!==desired){
        const fields={...parsed.frontmatter,status:desired};
        const result=await this.git.commit(type,id,remote.revision,parsed.body,fields,new Map(),action);
        revision=result.commit;sourceBlob=result.revision;
        this.db.prepare('UPDATE drafts SET frontmatter_json=?,base_revision=?,version=version+1,updated_at=? WHERE content_type=? AND content_id=? AND version=?').run(JSON.stringify(fields),sourceBlob,Date.now(),type,id,saved.version);
        saved=this.row(type,id)!;
      }
      this.audit(actor,'publication-source',type,id,'ok',revision);
      return {entry:saved,revision,sourceBlob};
    }finally{this.transitioning.delete(key);this.committing.delete(key);}
  }
  async rebase(type:ContentType,id:string,input:unknown,actor:string){
    if(this.taxonomyBusy)throw new ContentError('TAXONOMY_BUSY','분류 변경 중입니다. 잠시 후 다시 시도하세요.',409);
    const version=validatedVersion(input);
    if(!isRecord(input)||!validRevision(input.revision)||!this.git)throw new ContentError('INVALID_REVISION','원본 버전을 확인하세요.',400);
    const key=type+'/'+id;
    if(this.committing.has(key))throw new ContentError('COMMIT_BUSY','이미 저장 중입니다.',409);
    this.committing.add(key);
    try {
      const before=this.row(type,id);
      if(!before||before.version!==version)throw new ContentError('DRAFT_CONFLICT','최신 편집본을 확인하세요.',409,before);
      const current=await this.git.get(type,id);
      if((current?.revision??null)!==input.revision)throw new ContentError('GIT_CONFLICT','원본이 다시 변경되었습니다.',409,current?{revision:current.revision,...parseSource(type,id,current.source)}:null);
      const r=this.db.prepare('UPDATE drafts SET base_revision=?,version=version+1 WHERE content_type=? AND content_id=? AND version=?').run(input.revision,type,id,version);
      if(r.changes!==1)throw new ContentError('DRAFT_CONFLICT','최신 편집본을 확인하세요.',409,this.row(type,id));
      this.audit(actor,'reviewed-rebase',type,id,'ok',input.revision);
      return this.row(type,id)!;
    }finally{this.committing.delete(key);}
  }
}
export {types};
