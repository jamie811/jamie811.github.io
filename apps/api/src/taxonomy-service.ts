import { ContentError, blobRevision, isRecord, parseSource, serialize } from './content-model.ts';
import { makeTaxonomyPlan, references, taxonomyInput } from './taxonomy-model.ts';
import type { TaxonomyChange, TaxonomyKind, TaxonomySnapshot } from './taxonomy-model.ts';
import type { ContentType, Fields } from './content-model.ts';
import type { ContentService } from './content-service.ts';
import type { PublicationService } from './publication-service.ts';

export class TaxonomyService{
  readonly content:ContentService;readonly publication:PublicationService;
  constructor(content:ContentService,publication:PublicationService){this.content=content;this.publication=publication;}
  async snapshot(){
    const git=this.content.git;
    if(!git?.taxonomySnapshot||!git.commitTaxonomy)throw new ContentError('GIT_NOT_CONFIGURED','Git 분류 연결을 확인하세요.',503);
    return git.taxonomySnapshot();
  }
  private locals(snapshot:TaxonomySnapshot,change:TaxonomyChange,affected:ReturnType<typeof makeTaxonomyPlan>['affected']){
    if(change.operation!=='merge'&&change.operation!=='delete')return {blockers:[],clean:[]};
    const rows=this.content.db.prepare("SELECT content_type,content_id FROM drafts WHERE content_type IN ('posts','projects')").all();
    const blockers:{type:ContentType;id:string;title:string}[]=[],clean:NonNullable<ReturnType<ContentService['row']>>[]=[];
    for(const row of rows){
      const type=row.content_type as ContentType,id=String(row.content_id),local=this.content.row(type,id)!;
      if(!references(change.kind,type,local.frontmatter,change.id)&&!affected.some(x=>x.type===type&&x.id===id))continue;
      const remote=snapshot.entries.find(x=>x.type===type&&x.id===id);
      let matches=false;
      try{matches=!!remote&&local.baseRevision===remote.revision&&serialize(type,id,local.body,local.frontmatter)===serialize(type,id,parseSource(type,id,remote.source).body,parseSource(type,id,remote.source).frontmatter);}catch{/* unsaved invalid draft */}
      if(matches)clean.push(local);else blockers.push({type,id,title:String(local.frontmatter.title??id)});
    }
    return {blockers,clean};
  }
  async list(){
    const s=await this.snapshot();
    const counts=(kind:TaxonomyKind)=>s[kind].map(item=>({...item,count:s.entries.filter(e=>references(kind,e.type,parseSource(e.type,e.id,e.source).frontmatter,item.id)).length}));
    return {categories:counts('categories'),tags:counts('tags'),head:s.head};
  }
  private async plan(input:unknown){
    const change=taxonomyInput(input),snapshot=await this.snapshot(),plan=makeTaxonomyPlan(snapshot,change);
    return {snapshot,plan,...this.locals(snapshot,change,plan.affected)};
  }
  async preview(input:unknown){
    const {plan,blockers}=await this.plan(input);
    return {previewId:plan.previewId,targets:plan.targets,affected:plan.affected.map(({type,id,title,status})=>({type,id,title,status})),blockers,items:plan.items};
  }
  async apply(input:unknown,actor:string){
    if(!isRecord(input)||input.confirmed!==true||typeof input.previewId!=='string')throw new ContentError('INVALID_REQUEST','변경 미리보기와 발행 확인이 필요합니다.',400);
    if(this.content.taxonomyBusy||this.content.committing.size||this.publication.hasActive())throw new ContentError('TAXONOMY_BUSY','편집 저장 또는 발행 작업을 먼저 완료하세요.',409);
    this.content.taxonomyBusy=true;
    try{
      await this.publication.checkTaxonomy();
      const {snapshot,plan,blockers,clean}=await this.plan(input);
      if(plan.previewId!==input.previewId)throw new ContentError('TAXONOMY_CONFLICT','원본이 변경되었습니다. 다시 미리보기 하세요.',409);
      if(blockers.length)throw new ContentError('DRAFT_CONFLICT','영향받는 미저장 또는 충돌 편집본을 먼저 해결하세요.',409,blockers);
      const revision=plan.changes.length?await this.content.git!.commitTaxonomy!(snapshot.head,plan.changes):snapshot.head;
      this.content.db.exec('BEGIN IMMEDIATE');
      try{
        for(const local of clean){
          const next=plan.affected.find(x=>x.id===local.id&&x.type===local.type)?.next;
          if(!next)continue;
          const updated:Fields=parseSource(local.type,local.id,next).frontmatter;
          const result=this.content.db.prepare('UPDATE drafts SET frontmatter_json=?,base_revision=?,version=version+1,updated_at=? WHERE content_type=? AND content_id=? AND version=?').run(JSON.stringify(updated),blobRevision(next),Date.now(),local.type,local.id,local.version);
          if(result.changes!==1)throw Error('Draft changed');
        }
        const target={type:'taxonomy' as const,id:plan.kind,action:'publish' as const,sourceBlob:plan.changes.length?blobRevision(plan.source):snapshot.revisions[plan.kind],members:plan.members};
        const job=this.publication.queueTaxonomy(target,revision);
        this.content.db.prepare('INSERT INTO audit_events(actor_id,action,target,revision,result,created_at) VALUES (?,?,?,?,?,?)').run(actor,'taxonomy-'+plan.change.operation,'taxonomy/'+plan.kind,revision,'queued',Date.now());
        this.content.db.exec('COMMIT');
        return {job,revision};
      }catch(e){this.content.db.exec('ROLLBACK');throw e;}
    }finally{this.content.taxonomyBusy=false;}
  }
}
