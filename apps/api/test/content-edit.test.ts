import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openContentDatabase} from '../src/content-db.ts';
import {ContentService} from '../src/content-service.ts';
import {ContentError,serialize,blobRevision,parseSource} from '../src/content-model.ts';
import type {ContentGit,RemoteEntry} from '../src/content-git.ts';
import {createApp,SESSION_COOKIE} from '../src/app.ts';
import {AuthStore,csrfToken} from '../src/auth-store.ts';
import {config,identity,signingFixture} from './helpers.ts';

const fields={id:'sample-post',status:'draft',title:'합성 글',description:'테스트 설명',categoryId:'dev',slug:'sample-post',createdAt:'2026-12-31T00:00:00Z'};
const actor='12345';
const valid=(code:string)=>(e:unknown)=>e instanceof ContentError&&e.code===code;
function fakeGit():ContentGit&{remote:RemoteEntry|null;fail:boolean;calls:number;pause?:()=>Promise<void>}{
  const fake={remote:null as RemoteEntry|null,fail:false,calls:0,pause:undefined as (()=>Promise<void>)|undefined,
    async list(){if(fake.fail)throw Error('offline');return fake.remote?[fake.remote]:[];},
    async get(){if(fake.fail)throw Error('offline');return fake.remote;},
    async commit(type:RemoteEntry['type'],id:string,base:string|null,body:string,data:Record<string,unknown>){
      fake.calls++;if(fake.pause)await fake.pause();
      if(fake.fail)throw new ContentError('GIT_UNAVAILABLE','offline',503);
      if((fake.remote?.revision??null)!==base)throw new ContentError('GIT_CONFLICT','conflict',409);
      const source=serialize(type,id,body,data),revision=blobRevision(source);
      fake.remote={type,id,source,revision,head:'b'.repeat(40)};
      return {commit:fake.remote.head,revision,unchanged:false};
    }};
  return fake;
}
test('SQLite CAS, incomplete draft, retry after response loss, reopening and no accidental overwrite',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'content-edit-'));
  try{
    const path=join(dir,'admin.sqlite');let db=openContentDatabase(path);let service=new ContentService(db);
    const e=await service.create('posts',{id:'sample-post'},actor);
    assert.equal(e.version,1);assert.equal(e.frontmatter.title,'');
    const payload={version:1,baseRevision:null,body:'한글 입력',frontmatter:fields};
    const saved=service.save('posts',e.id,payload,actor);
    assert.equal(saved.version,2);
    assert.equal(service.save('posts',e.id,payload,actor).version,2);
    assert.throws(()=>service.save('posts',e.id,{...payload,body:'다른 탭 덮어쓰기'},actor),valid('DRAFT_CONFLICT'));
    assert.throws(()=>service.save('posts',e.id,{...payload,version:2,frontmatter:{...fields,status:'published'}},actor),valid('INVALID_STATUS'));
    db.close();db=openContentDatabase(path);service=new ContentService(db);
    assert.equal((await service.detail('posts',e.id)).entry.body,'한글 입력');
    await assert.rejects(service.commit('posts',e.id,{version:2,baseRevision:null},actor),valid('GIT_NOT_CONFIGURED'));
    assert.equal(service.row('posts',e.id)?.body,'한글 입력');db.close();
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('list merges private Git originals and local versions; failed Git save retains data; concurrent autosave survives commit',async()=>{
  const db=openContentDatabase(':memory:'),git=fakeGit(),service=new ContentService(db,git);
  try{
    const source=serialize('posts','sample-post','Git original',fields);
    git.remote={type:'posts',id:'sample-post',source,revision:blobRevision(source),head:'b'.repeat(40)};
    const list=await service.list('posts');assert.equal(list.gitStatus,'connected');assert.equal(list.items[0]?.version,0);
    const initial=(await service.detail('posts','sample-post')).entry;
    const local=service.save('posts',initial.id,{...initial,body:'local edit'},actor);
    git.fail=true;
    await assert.rejects(service.commit('posts',initial.id,local,actor),valid('GIT_UNAVAILABLE'));
    assert.equal(service.row('posts',initial.id)?.body,'local edit');
    assert.equal((await service.list('posts')).gitStatus,'unavailable');
    git.fail=false;
    let resume!:()=>void;git.pause=()=>new Promise(resolve=>{resume=resolve;});
    const commit=service.commit('posts',initial.id,local,actor);
    const later=service.save('posts',initial.id,{...local,body:'newer edit'},actor);
    resume();const result=await commit;
    assert.equal(result.dirty,true);assert.equal(result.entry.body,'newer edit');
    assert.equal(result.entry.version,later.version+1);
    assert.equal(parseSource('posts',initial.id,git.remote!.source).body,'local edit');
  }finally{db.close();}
});
test('conflicting original requires explicit reviewed rebase; old base never overwrites',async()=>{
  const db=openContentDatabase(':memory:'),git=fakeGit(),service=new ContentService(db,git);
  try{
    const e=await service.create('posts',{id:'sample-post'},actor);
    const saved=service.save('posts',e.id,{...e,frontmatter:fields,body:'new local'},actor);
    const text=serialize('posts',e.id,'external change',fields);
    git.remote={type:'posts',id:e.id,source:text,revision:blobRevision(text),head:'c'.repeat(40)};
    await assert.rejects(service.commit('posts',e.id,saved,actor),valid('GIT_CONFLICT'));
    assert.equal(service.row('posts',e.id)?.body,'new local');
    await assert.rejects(service.rebase('posts',e.id,{version:saved.version,revision:'d'.repeat(40)},actor),valid('GIT_CONFLICT'));
    const rebased=await service.rebase('posts',e.id,{version:saved.version,revision:git.remote.revision},actor);
    assert.equal(rebased.body,'new local');const result=await service.commit('posts',e.id,rebased,actor);
    assert.equal(result.dirty,false);
  }finally{db.close();}
});
test('content routes require Access, session and CSRF; invalid targets and incomplete Git save rejected',async()=>{
  const db=openContentDatabase(':memory:'),store=new AuthStore(':memory:');
  try{
    const {verify,makeToken}=await signingFixture();
    const app=createApp('/unused',{config,store,verifyAccess:verify,githubIdentity:async()=>null,content:new ContentService(db)});
    const token=store.issue(identity,config.githubUserId);
    const access={'Cf-Access-Jwt-Assertion':await makeToken()};
    const signed={...access,Cookie:SESSION_COOKIE+'='+token};
    const mutate={...signed,Origin:config.publicOrigin,'X-CSRF-Token':csrfToken(token),'Content-Type':'application/json'};
    const uri='/api/content/posts';
    assert.equal((await app.request(uri)).status,401);
    assert.equal((await app.request(uri,{headers:access})).status,401);
    assert.equal((await app.request(uri,{method:'POST',headers:signed,body:'{"id":"sample-post"}'})).status,403);
    assert.equal((await app.request(uri,{method:'POST',headers:mutate,body:'{"id":"../x"}'})).status,400);
    assert.equal((await app.request('/api/content/settings',{headers:signed})).status,400);
    const create=await app.request(uri,{method:'POST',headers:mutate,body:'{"id":"sample-post"}'});
    assert.equal(create.status,201);
    const response=await app.request(uri+'/sample-post/draft',{method:'PUT',headers:mutate,body:JSON.stringify({version:1,baseRevision:null,body:'합성',frontmatter:fields})});
    assert.equal(response.status,200);assert.equal((await response.json() as {version:number}).version,2);
    assert.equal((await app.request(uri+'/sample-post/commit',{method:'POST',headers:mutate,body:'{"version":2,"baseRevision":null}'})).status,503);
    assert.equal((await app.request(uri+'/sample-post',{headers:signed})).headers.get('cache-control'),'no-store');
    assert.equal((await app.request(uri+'/sample-post/draft',{method:'PUT',headers:mutate,body:JSON.stringify({version:2,body:'x'.repeat(900000),frontmatter:fields,baseRevision:null})})).status,413);
    assert.equal(db.prepare('SELECT body FROM drafts').get()?.body,'합성');
  }finally{db.close();store.close();}
});
test('shared source schema, project and about, HTML and unsafe paths rejected; code example preserved',()=>{
  assert.throws(()=>serialize('posts','sample-post','body',{...fields,title:''}),valid('VALIDATION'));
  assert.throws(()=>serialize('posts','sample-post','<script>bad</script>',fields),valid('VALIDATION'));
  assert.match(serialize('posts','sample-post','```html\n<script>example</script>\n```',fields),/example/);
  assert.throws(()=>serialize('pages','other','body',{...fields,id:'other'}),valid('INVALID_DRAFT'));
  assert.match(serialize('pages','about','body',{id:'about',title:'합성',description:'설명',createdAt:fields.createdAt,status:'draft'}),/about/);
  assert.match(serialize('projects','project','body',{id:'project',slug:'project',title:'합성',description:'설명',createdAt:fields.createdAt,status:'draft',role:'개발'}),/project/);
});
