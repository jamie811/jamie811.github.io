import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,writeFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openContentDatabase} from '../src/content-db.ts';
import {ContentService} from '../src/content-service.ts';
import {PublicationService} from '../src/publication-service.ts';
import {TaxonomyService} from '../src/taxonomy-service.ts';
import {makeTaxonomyPlan,taxonomyInput,taxonomyItems} from '../src/taxonomy-model.ts';
import type {TaxonomySnapshot,TaxonomyFile} from '../src/taxonomy-model.ts';
import type {ContentGit,RemoteEntry} from '../src/content-git.ts';
import {blobRevision,serialize,parseSource,ContentError} from '../src/content-model.ts';
import type {ContentType} from '../src/content-model.ts';
import type {PublicationActions,PublishTarget,Run} from '../src/publication-actions.ts';
import {targetText,titleFor} from '../src/publication-actions.ts';
import {backupStatus,dashboard} from '../src/dashboard.ts';
import {createApp,SESSION_COOKIE} from '../src/app.ts';
import {AuthStore,csrfToken} from '../src/auth-store.ts';
import {config,identity,signingFixture} from './helpers.ts';
const sha=(s:string)=>s.repeat(40);
const actor='12345';
const valid=(code:string)=>(e:unknown)=>e instanceof ContentError&&e.code===code;
function remote(type:ContentType,id:string,status:string,tags=['old','new']):RemoteEntry{
  const fields={id,status,title:id,description:'합성 설명',slug:id,createdAt:'2026-12-31T00:00:00Z',tagIds:tags,...(type==='posts'?{categoryId:'dev'}:{role:'테스트'})};
  const source=serialize(type,id,'synthetic body',fields);return {type,id,source,revision:blobRevision(source),head:sha('a')};
}
function fixture(){
  let snapshot:TaxonomySnapshot={head:sha('a'),categories:[{id:'dev',name:'개발'},{id:'other',name:'기타'}],tags:[{id:'old',name:'이전'},{id:'new',name:'새 태그'}],revisions:{categories:sha('c'),tags:sha('d')},entries:[remote('posts','published-post','published'),remote('posts','draft-post','draft'),remote('projects','project-one','published')]};
  let writes=0,run:Run|null=null;const dispatches:PublishTarget[]=[];
  const git:ContentGit={
    async list(type){return snapshot.entries.filter(e=>e.type===type);},
    async get(type,id){return snapshot.entries.find(e=>e.type===type&&e.id===id)??null;},
    async commit(){throw Error('not used');},
    async taxonomySnapshot(){return structuredClone(snapshot);},
    async commitTaxonomy(head:string,files:TaxonomyFile[]){
      assert.equal(head,snapshot.head);writes++;
      const next=sha('b');
      for(const f of files){
        if(f.path.startsWith('taxonomy/')){const kind=f.path==='taxonomy/tags.yml'?'tags':'categories';snapshot[kind]=taxonomyItems(kind,f.source);snapshot.revisions[kind]=blobRevision(f.source);}
        else {const [type,id]=f.path.split('/');const e=snapshot.entries.find(x=>x.type===type&&x.id===id)!;e.source=f.source;e.revision=blobRevision(f.source);}
      }
      snapshot={...snapshot,head:next,entries:snapshot.entries.map(e=>({...e,head:next}))};
      return next;
    }
  };
  const content=new ContentService(openContentDatabase(':memory:'),git);
  const actions:PublicationActions={async check(){},async find(){return run;},async get(){return run!;},async jobs(){return [{name:'공개 확인',status:'completed',conclusion:'success',steps:[]}];},async dispatch(target){dispatches.push(target);return 'accepted';}};
  const publication=new PublicationService(content,actions,async()=>({state:'live',releaseCommit:sha('f'),sourceRevision:snapshot.head}));
  const taxonomy=new TaxonomyService(content,publication);
  return {content,publication,taxonomy,snapshot:()=>snapshot,writes:()=>writes,dispatches,setRun:(r:Run)=>run=r,advance:()=>{snapshot.head=sha('e');}};
}
const merge={kind:'tags',operation:'merge',id:'old',replacement:'new'};
test('taxonomy preview: names, stable IDs, used deletion, last category, invalid replacement and deduplication',()=>{
  const s=fixture().snapshot();
  const plan=makeTaxonomyPlan(s,taxonomyInput(merge));
  assert.equal(plan.affected.length,3);assert.equal(plan.members.length,2);assert.equal(plan.changes.length,4);
  assert.equal(targetText({type:'taxonomy',id:'tags',action:'publish',sourceBlob:sha('a'),members:plan.members}),'taxonomy/tags, post/published-post, project/project-one');
  const files=plan.changes.filter(f=>f.path.endsWith('index.md'));
  for(const f of files){const [type,id]=f.path.split('/');assert.deepEqual(parseSource(type as ContentType,id!,f.source).frontmatter.tagIds,['new']);}
  assert.throws(()=>makeTaxonomyPlan(s,taxonomyInput({kind:'tags',operation:'delete',id:'old'})),valid('TAXONOMY_INVALID'));
  assert.throws(()=>makeTaxonomyPlan(s,taxonomyInput({...merge,replacement:'old'})),valid('TAXONOMY_INVALID'));
  assert.throws(()=>makeTaxonomyPlan({...s,categories:[{id:'other',name:'기타'}]},taxonomyInput({kind:'categories',operation:'delete',id:'other'})),valid('TAXONOMY_INVALID'));
  const rename=makeTaxonomyPlan(s,taxonomyInput({kind:'tags',operation:'rename',id:'old',name:'변경'}));
  assert.equal(rename.items.find(x=>x.id==='old')?.name,'변경');assert.equal(rename.changes.length,1);
  const add=makeTaxonomyPlan(s,taxonomyInput({kind:'tags',operation:'create',id:'third',name:'세 번째'}));assert.equal(add.items.length,3);
});
test('preview and apply atomically migrate clean draft, never publish a private draft, use one persistent group',async()=>{
  const f=fixture();const detail=await f.content.detail('posts','draft-post');const local=f.content.save('posts','draft-post',detail.entry,actor);
  const preview=await f.taxonomy.preview(merge);assert.equal(preview.blockers.length,0);
  const result=await f.taxonomy.apply({...merge,previewId:preview.previewId,confirmed:true},actor);
  assert.equal(f.writes(),1);assert.equal(result.job.target.members?.length,2);assert.equal(result.job.revision,sha('b'));
  assert.equal(f.content.row('posts','draft-post')?.version,local.version+1);
  assert.deepEqual(f.content.row('posts','draft-post')?.frontmatter.tagIds,['new']);
  assert.equal(f.content.db.prepare("SELECT kind FROM jobs").get()?.kind,'taxonomy-publication');
  assert.equal(f.publication.list().length,1);
  await assert.rejects(f.taxonomy.apply({...merge,previewId:preview.previewId,confirmed:true},actor),valid('TAXONOMY_BUSY'));
  await f.publication.tick();assert.equal(f.dispatches.length,1);assert.match(titleFor(result.job.target,result.job.id),/^발행: taxonomy\/tags, post\/published-post, project\/project-one /);
  f.setRun({id:'123',status:'completed',conclusion:'success'});await f.publication.tick();
  assert.equal(f.publication.get(result.job.id).status,'succeeded');
});
test('stale preview and unsaved draft block without Git write',async()=>{
  const f=fixture();
  const p=await f.taxonomy.preview(merge);
  f.advance();await assert.rejects(f.taxonomy.apply({...merge,previewId:p.previewId,confirmed:true},actor),valid('TAXONOMY_CONFLICT'));
  const d=await f.content.detail('posts','draft-post');f.content.save('posts','draft-post',{...d.entry,body:'new unsaved text'},actor);
  const p2=await f.taxonomy.preview(merge);assert.equal(p2.blockers[0]?.id,'draft-post');
  await assert.rejects(f.taxonomy.apply({...merge,previewId:p2.previewId,confirmed:true},actor),valid('DRAFT_CONFLICT'));
  assert.equal(f.writes(),0);assert.equal(f.content.row('posts','draft-post')?.body,'new unsaved text');
});
test('backup status is validated and dashboard explicitly separates intent from deployed manifest',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'taxonomy-backup-'));
  try{const file=join(dir,'status');assert.equal(await backupStatus(file),null);
    await writeFile(file,JSON.stringify({result:'ok',lastSuccess:'2026-12-31T00:00:00Z',attemptAt:'2026-12-31T00:00:01Z',secret:'NOT RETURNED'}));
    assert.deepEqual(await backupStatus(file),{result:'ok',lastSuccess:'2026-12-31T00:00:00Z',attemptAt:'2026-12-31T00:00:01Z'});
    const link=join(dir,'link');await symlink(file,link);assert.equal(await backupStatus(link),null);
    const f=fixture();const summary=await dashboard(f.content,f.publication,file);assert.equal(summary.counts.published,2);assert.equal(summary.counts.draft,1);assert.equal(summary.complete,true);assert.equal(summary.published,null);assert.equal(summary.backup?.result,'ok');
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('taxonomy and dashboard require Access, app session and CSRF for changes',async()=>{
  const f=fixture(),{verify,makeToken}=await signingFixture(),store=new AuthStore(':memory:');
  try{
    const app=createApp('/unused',{config,store,verifyAccess:verify,githubIdentity:async()=>null,content:f.content,publication:f.publication});
    const access=await makeToken(),token=store.issue(identity,config.githubUserId),signed={'Cf-Access-Jwt-Assertion':access,Cookie:SESSION_COOKIE+'='+token};
    assert.equal((await app.request('/api/taxonomy')).status,401);
    assert.equal((await app.request('/api/dashboard',{headers:{'Cf-Access-Jwt-Assertion':access}})).status,401);
    assert.equal((await app.request('/api/dashboard',{headers:signed})).status,200);
    assert.equal((await app.request('/api/taxonomy',{headers:signed})).status,200);
    const options={method:'POST',headers:{...signed,Origin:config.publicOrigin,'Content-Type':'application/json'},body:JSON.stringify(merge)};
    assert.equal((await app.request('/api/taxonomy/changes/preview',options)).status,403);
    assert.equal((await app.request('/api/taxonomy/changes/preview',{...options,headers:{...options.headers,'X-CSRF-Token':csrfToken(token)}})).status,200);
  }finally{store.close();}
});
