import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import { openContentDatabase } from '../src/content-db.ts';
import { ContentService } from '../src/content-service.ts';
import { ContentError, blobRevision, serialize, parseSource } from '../src/content-model.ts';
import type { ContentType, Fields } from '../src/content-model.ts';
import type { ContentGit, RemoteEntry, PublicationAction } from '../src/content-git.ts';
import { PublicationService } from '../src/publication-service.ts';
import { createPublicationActions, titleFor } from '../src/publication-actions.ts';
import type { PublicationActions, PublishTarget, Run, RunJob } from '../src/publication-actions.ts';
import { createPublicObserver } from '../src/public-status.ts';
import type { PublicState } from '../src/public-status.ts';
import { createApp,SESSION_COOKIE } from '../src/app.ts';
import { AuthStore,csrfToken } from '../src/auth-store.ts';
import { config,identity,signingFixture } from './helpers.ts';
const id='sample-post',actor='12345',fields={id,status:'draft',title:'합성',description:'설명',categoryId:'dev',slug:id,createdAt:'2026-12-31T00:00:00Z'};
const sha=(n:string)=>n.repeat(40);
const valid=(code:string)=>(e:unknown)=>e instanceof ContentError&&e.code===code;
function fixture(){
  const db=openContentDatabase(':memory:');
  let time=1700000000000,seq=0;
  let remote:RemoteEntry={type:'posts',id,source:serialize('posts',id,'sample body',fields),revision:'',head:sha('a')};
  remote.revision=blobRevision(remote.source);
  const git:ContentGit={
    async get(){return remote;},async list(){return [remote];},
    async commit(type:ContentType,id:string,base:string|null,body:string,frontmatter:Fields,_assets?:Map<string,Buffer>,intent?:PublicationAction){
      assert.equal(base,remote.revision);assert.ok(intent);assert.equal(body,parseSource(type,id,remote.source).body);
      const source=serialize(type,id,body,frontmatter),revision=blobRevision(source);
      remote={type,id,source,revision,head:sha(String(++seq))};
      return {revision,commit:remote.head,unchanged:false};
    }
  };
  const content=new ContentService(db,git);
  let runs:Run|null=null,jobs:RunJob[]=[],dispatches=0,result:'accepted'|'uncertain'|'rejected'='accepted',checkFail=false,findFail=false;
  const actions:PublicationActions={
    async check(){if(checkFail)throw new ContentError('ACTIONS_UNAVAILABLE','offline',503);},
    async find(){if(findFail)throw Error('offline');return runs;},
    async get(_target,_id,rid){assert.equal(rid,runs?.id);return runs!;},async jobs(){return jobs;},
    async dispatch(_target,revision){assert.equal(revision,remote.head);dispatches++;return result;}
  };
  let publicState:PublicState={state:'not-live',releaseCommit:sha('f')};
  const observe=async()=>publicState;
  const service=new PublicationService(content,actions,observe,()=>time);
  return {db,content,actions,service,observe,dispatches:()=>dispatches,remote:()=>remote,
    setRun:(r:Run|null,j:RunJob[]=[])=>{runs=r;jobs=j;},setDispatch:(r:typeof result)=>{result=r;},advance:(ms:number)=>{time+=ms;},now:()=>time,setPublic:(v:PublicState)=>{publicState=v;},
    failCheck:()=>{checkFail=true;},failFind:(v:boolean)=>{findFail=v;},
    editRemote:()=>{const source=serialize('posts',id,'changed',{...fields,status:'published'});remote={type:'posts',id,source,revision:blobRevision(source),head:sha('c')};},
    save:async()=>{const detail=await content.detail('posts',id);return content.save('posts',id,detail.entry,actor);}
  };
}
const confirm=(success=true):RunJob=>({name:'공개 확인',status:'completed',conclusion:success?'success':'failure',steps:[{name:'사이트에서 확인 (최대 15분)',conclusion:success?'success':'failure'}]});
test('publication pins saved source, denies duplicate and unexpected status, durable dispatch and confirms only trusted workflow',async()=>{
 const f=fixture();
 try{
   const saved=await f.save();
   const req={version:saved.version,baseRevision:saved.baseRevision,action:'publish',confirmed:true};
   await assert.rejects(f.service.start('posts',id,{...req,confirmed:false},actor),valid('INVALID_REQUEST'));
   const {entry,job}=await f.service.start('posts',id,req,actor);
   assert.equal(entry.frontmatter.status,'published');assert.equal(job.revision,f.remote().head);assert.equal(job.target.sourceBlob,entry.baseRevision);
   await assert.rejects(f.service.start('posts',id,{...req,version:entry.version,baseRevision:entry.baseRevision},actor),valid('PUBLICATION_BUSY'));
   assert.equal(f.dispatches(),0);await f.service.tick();assert.equal(f.dispatches(),1);
   assert.equal(f.service.get(job.id).stage,'awaiting-run');
   // Restart: the queued dispatch has already been attempted, no extra call.
   const restarted=new PublicationService(f.content,f.actions,f.observe,f.now);await restarted.tick();assert.equal(f.dispatches(),1);
   f.setRun({id:'123',status:'in_progress',conclusion:null},[{name:'first / 사이트 빌드',status:'in_progress',conclusion:null,steps:[]}]);
   await restarted.tick();assert.equal(restarted.get(job.id).stage,'building');assert.equal(restarted.get(job.id).runId,'123');
   f.setRun({id:'123',status:'completed',conclusion:'success'},[confirm()]);await restarted.tick();assert.equal(restarted.get(job.id).status,'succeeded');
   assert.equal(f.dispatches(),1);
 }finally{f.db.close();}
});
test('dirty or stale source and missing Actions permission never change Git status',async()=>{
 const f=fixture();
 try{
   const saved=await f.save();const dirty=f.content.save('posts',id,{...saved,body:'unsaved'},actor);
   await assert.rejects(f.service.start('posts',id,{...dirty,action:'publish',confirmed:true},actor),valid('DRAFT_CONFLICT'));
   assert.equal(parseSource('posts',id,f.remote().source).frontmatter.status,'draft');
   f.failCheck();await assert.rejects(f.service.start('posts',id,{...dirty,action:'publish',confirmed:true},actor),valid('ACTIONS_UNAVAILABLE'));
   assert.equal(f.dispatches(),0);assert.equal(f.service.list().length,0);
 }finally{f.db.close();}
});
test('uncertain dispatch never auto-repeats; verified no run and explicit retry; old source rejected',async()=>{
 const f=fixture();
 try{
   const saved=await f.save();const {job}=await f.service.start('posts',id,{...saved,action:'publish',confirmed:true},actor);
   f.setDispatch('uncertain');await f.service.tick();assert.equal(f.dispatches(),1);
   f.advance(360000);f.failFind(true);await f.service.tick();assert.equal(f.service.get(job.id).status,'queued');assert.equal(f.dispatches(),1);
   f.failFind(false);await f.service.tick();assert.equal(f.service.get(job.id).errorCode,'DISPATCH_UNCERTAIN');
   await f.service.retry(job.id,{confirmed:true},actor);await f.service.tick();assert.equal(f.dispatches(),2);
   f.advance(360000);await f.service.tick();f.editRemote();
   await assert.rejects(f.service.retry(job.id,{confirmed:true},actor),valid('SOURCE_CHANGED'));assert.equal(f.dispatches(),2);
 }finally{f.db.close();}
});
test('reconcile previously undiscovered run, failed site confirmation requires Pages-only retry and exact revision',async()=>{
 const f=fixture();
 try{
   const saved=await f.save();const {job}=await f.service.start('posts',id,{...saved,action:'publish',confirmed:true},actor);
   f.setDispatch('uncertain');await f.service.tick();f.advance(360000);await f.service.tick();
   f.setRun({id:'99',status:'completed',conclusion:'failure'},[confirm(false)]);
   const found=await f.service.retry(job.id,{confirmed:true},actor);assert.equal(found.errorCode,'PUBLIC_CONFIRM_NEEDED');assert.equal(f.dispatches(),1);
   await assert.rejects(f.service.retry(job.id,{confirmed:true},actor),valid('CANNOT_RETRY'));
   f.setPublic({state:'live',sourceRevision:sha('f'),releaseCommit:sha('b')});assert.equal((await f.service.recheck(job.id,actor)).job.status,'failed');
   f.setPublic({state:'live',sourceRevision:job.revision,releaseCommit:sha('b')});const checked=await f.service.recheck(job.id,actor);assert.equal(checked.job.status,'succeeded');assert.equal(checked.job.publicCommit,sha('b'));
 }finally{f.db.close();}
});
test('archive preserves source body; public status independent; cancel only before dispatch; About cannot withdraw',async()=>{
 const f=fixture();
 try{
   const saved=await f.save();const first=await f.service.start('posts',id,{...saved,action:'publish',confirmed:true},actor);
   f.setRun({id:'100',status:'completed',conclusion:'success'},[confirm()]);await f.service.tick();
   f.setRun(null);f.setPublic({state:'live',slug:'previous-slug',releaseCommit:sha('e'),sourceRevision:first.job.revision});
   const next=await f.service.start('posts',id,{...first.entry,action:'unpublish',confirmed:true},actor);
   assert.equal(next.entry.frontmatter.status,'archived');assert.equal(next.entry.body,'sample body');
   assert.ok(next.job.target.previousSlugs?.includes('previous-slug'));
   assert.equal((await f.service.status('posts',id)).publicState.state,'live');
   assert.equal(f.service.cancel(next.job.id,actor).status,'cancelled');
   assert.equal(f.dispatches(),0);
   await assert.rejects(f.service.start('pages','about',{action:'unpublish',confirmed:true},actor),valid('INVALID_STATUS'));
 }finally{f.db.close();}
});
test('Actions client scopes token to private repo and Actions only, validates job identity and exact workflow dispatch',async()=>{
 const privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'}).toString();
 const target:PublishTarget={type:'post',id,action:'publish',sourceBlob:sha('a'),slug:id},jid='12345678-1234-4123-8123-123456789012';
 const validRun={id:42,status:'queued',conclusion:null,display_title:titleFor(target,jid),head_branch:'main',event:'workflow_dispatch',path:'.github/workflows/publish.yml'};
 let dispatched=false;
 const request:typeof fetch=async(input,init)=>{
   const u=new URL(String(input));assert.equal(u.origin,'https://api.github.com');assert.equal(init?.redirect,'error');
   const path=u.pathname;const reply=(x:unknown)=>new Response(JSON.stringify(x));
   if(path==='/app/installations/2/access_tokens'){
     assert.deepEqual(JSON.parse(String(init?.body)),{repositories:['tech-blog-content'],permissions:{actions:'write'}});
     return reply({token:'test-actions',expires_at:new Date(Date.now()+3600000).toISOString()});
   }
   assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer test-actions');
   assert.ok(path.startsWith('/repos/jamie811/tech-blog-content'));
   if(path.endsWith('tech-blog-content'))return reply({private:true,full_name:'jamie811/tech-blog-content',default_branch:'main'});
   if(path.endsWith('/publish.yml'))return reply({state:'active',path:'.github/workflows/publish.yml'});
   if(path.endsWith('/runs'))return reply({workflow_runs:[{...validRun,display_title:'unrelated'},{...validRun,head_branch:'test'},validRun]});
   if(path.endsWith('/dispatches')){assert.deepEqual(JSON.parse(String(init?.body)),{ref:'main',inputs:{targets:'post/'+id,action:'publish',check_only:false,revision:sha('b'),job_id:jid}});dispatched=true;return new Response(null,{status:204});}
   throw Error('unexpected');
 };
 const actions=createPublicationActions({appId:'1',installationId:'2',privateKey},request);
 await actions.check();assert.equal((await actions.find(target,jid,Date.now()))?.id,'42');
 assert.equal(await actions.dispatch(target,sha('b'),jid),'accepted');assert.ok(dispatched);
});
test('public status checks deployed commit manifest and live/404 route, no auth or arbitrary URL',async()=>{
 const revision=sha('c'),commit=sha('d');
 let live=true,code=200;
 const request:typeof fetch=async(input,init)=>{
   const u=new URL(String(input));assert.equal(init?.redirect,'error');assert.equal(new Headers(init?.headers).has('Authorization'),false);
   if(u.origin==='https://blog.example.test'&&u.pathname==='/release.json')return Response.json({schemaVersion:1,commit});
   if(u.origin==='https://raw.githubusercontent.com'){assert.equal(u.pathname,'/jamie811/jamie811.github.io/'+commit+'/apps/web/src/content/manifest.json');return Response.json({schemaVersion:1,items:[{type:'post',id,sourceRevision:revision,firstPublishedAt:'2026-12-31T00:00:00Z',...(live?{state:'live',slug:id,lastPublishedAt:'2026-12-31T00:00:00Z',contentHash:'a'.repeat(64)}:{state:'withdrawn'})}]});}
   assert.equal(u.origin,'https://blog.example.test');assert.equal(u.pathname,'/blog/'+id+'/');return new Response(null,{status:code});
 };
 const target={type:'post' as const,id,slug:id};
 assert.equal((await createPublicObserver('https://blog.example.test/',request)(target)).state,'live');
 live=false;assert.equal((await createPublicObserver('https://blog.example.test/',request)(target)).state,'unknown');
 code=404;assert.equal((await createPublicObserver('https://blog.example.test/',request)(target)).state,'not-live');
});
test('publication routes honor Access, app session, CSRF, explicit confirmation',async()=>{
 const f=fixture(),store=new AuthStore(':memory:');
 try{
   const saved=await f.save(),{verify,makeToken}=await signingFixture();
   const app=createApp('/unused',{config,store,verifyAccess:verify,githubIdentity:async()=>null,content:f.content,publication:f.service});
   const token=store.issue(identity,config.githubUserId);const signed={'Cf-Access-Jwt-Assertion':await makeToken(),Cookie:SESSION_COOKIE+'='+token};
   const path='/api/publication/request/posts/'+id;
   assert.equal((await app.request('/api/publication/jobs')).status,401);
   assert.equal((await app.request(path,{method:'POST',headers:signed,body:'{}'})).status,403);
   const headers={...signed,Origin:config.publicOrigin,'X-CSRF-Token':csrfToken(token),'Content-Type':'application/json'};
   assert.equal((await app.request(path,{method:'POST',headers,body:JSON.stringify({...saved,action:'publish'})})).status,400);
   assert.equal((await app.request(path,{method:'POST',headers,body:JSON.stringify({...saved,action:'publish',confirmed:true})})).status,202);
   assert.equal(f.dispatches(),0);
 }finally{f.db.close();store.close();}
});
