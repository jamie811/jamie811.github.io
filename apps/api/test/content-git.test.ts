import assert from 'node:assert/strict';
import {test} from 'node:test';
import {generateKeyPairSync} from 'node:crypto';
import {createContentGit} from '../src/content-git.ts';
import {ContentError,serialize,blobRevision} from '../src/content-model.ts';

const privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'}).toString();
const repo='/repos/jamie811/tech-blog-content';
const fields={id:'sample-post',status:'draft',title:'합성',description:'설명',categoryId:'dev',slug:'sample-post',createdAt:'2026-12-31T00:00:00Z'};
const path='posts/sample-post/index.md';
function fixture(taxonomy=false){
  const files=new Map<string,string|Buffer>([['taxonomy/categories.yml','categories:\n  - id: dev\n    name: Dev\n'],['taxonomy/tags.yml','tags: []\n']]);
  let head='a'.repeat(40),writes=0,lose=false,moveHead=false,privateRepo=true;
  function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status});}
  const request:typeof fetch=async(input,init)=>{
    const url=new URL(String(input));assert.equal(url.origin,'https://api.github.com');
    const auth=new Headers(init?.headers).get('Authorization');
    assert.ok(auth?.startsWith('Bearer '));assert.equal(init?.redirect,'error');
    const p=url.pathname;
    if(p==='/app/installations/2/access_tokens'){
      assert.deepEqual(JSON.parse(String(init?.body)),{repositories:['tech-blog-content'],permissions:{contents:'write'}});
      return reply({token:'synthetic-token',expires_at:new Date(Date.now()+3600000).toISOString()});
    }
    assert.equal(auth,'Bearer synthetic-token');
    if(p===repo)return reply({private:privateRepo,full_name:'jamie811/tech-blog-content',default_branch:'main'});
    if(p===repo+'/git/ref/heads/main')return reply({object:{sha:head}});
    if(p===repo+'/git/commits/'+head)return reply({tree:{sha:'c'.repeat(40)}});
    if(p===repo+'/git/trees/'+'c'.repeat(40))return reply({truncated:false,tree:[...files].map(([path,s])=>({path,sha:blobRevision(s),mode:'100644',type:'blob',size:Buffer.byteLength(s)}))});
    if(p.startsWith(repo+'/git/blobs/')){const found=[...files.values()].find(s=>blobRevision(s)===p.split('/').at(-1));assert.notEqual(found,undefined);return reply({sha:blobRevision(found!),encoding:'base64',content:Buffer.from(found!).toString('base64')});}
    if(p==='/graphql'){
      const data=JSON.parse(String(init?.body));const input=data.variables.input;assert.equal(input.branch.repositoryNameWithOwner,'jamie811/tech-blog-content');assert.equal(input.branch.branchName,'main');assert.equal(input.expectedHeadOid,head);if(taxonomy){assert.equal(input.fileChanges.additions[0].path,'taxonomy/categories.yml');assert.equal(input.fileChanges.additions.length,2);assert.equal(input.fileChanges.additions[1].path,path);}else{assert.equal(input.fileChanges.additions[0].path,path);for(const a of input.fileChanges.additions)assert.match(a.path,/^posts\/sample-post\/(?:index\.md|[a-z0-9_-]+\.webp)$/);}
      if(moveHead){moveHead=false;head='d'.repeat(40);files.set(path,serialize('posts','sample-post','external edit',fields));return reply({errors:[{message:'head changed'}]});}
      writes++;for(const a of input.fileChanges.additions)files.set(a.path,a.path===path?Buffer.from(a.contents,'base64').toString():Buffer.from(a.contents,'base64'));head='b'.repeat(40);
      if(lose){lose=false;throw Error('response lost');}
      return reply({data:{createCommitOnBranch:{commit:{oid:head}}}});
    }
    throw Error('Unexpected path');
  };
  return {files,git:createContentGit({appId:'1',installationId:'2',privateKey},request),writes:()=>writes,lose:()=>{lose=true;},moveHead:()=>{moveHead=true;},publicRepo:()=>{privateRepo=false;}};
}
const code=(c:string)=>(e:unknown)=>e instanceof ContentError&&e.code===c;
test('GitHub App narrowly scopes token; one conditional commit and idempotent readback after lost response',async()=>{
  const f=fixture();f.lose();
  const result=await f.git.commit('posts','sample-post',null,'synthetic body',fields);
  assert.equal(result.unchanged,true);assert.equal(f.writes(),1);
  const retry=await f.git.commit('posts','sample-post',null,'synthetic body',fields);
  assert.equal(retry.revision,result.revision);assert.equal(f.writes(),1);
  const list=await f.git.list('posts');assert.equal(list.length,1);assert.equal(list[0]?.revision,result.revision);
  await assert.rejects(f.git.commit('posts','sample-post',null,'another change',fields),code('GIT_CONFLICT'));
  assert.equal(f.writes(),1);
});
test('expected branch head race detects changed file without retry overwrite',async()=>{
  const f=fixture();f.moveHead();
  await assert.rejects(f.git.commit('posts','sample-post',null,'mine',fields),code('GIT_CONFLICT'));
  assert.equal(f.writes(),0);assert.match(String(f.files.get(path)??''),/external edit/);
});
test('reject duplicate slug, bad taxonomy and public repository',async()=>{
  const f=fixture();
  f.files.set('posts/other/index.md',serialize('posts','other','another',{...fields,id:'other'}));
  await assert.rejects(f.git.commit('posts','sample-post',null,'mine',fields),code('VALIDATION'));
  f.files.delete('posts/other/index.md');
  await assert.rejects(f.git.commit('posts','sample-post',null,'mine',{...fields,categoryId:'not-real'}),code('VALIDATION'));
  assert.equal(f.writes(),0);
  const other=fixture();other.publicRepo();
  await assert.rejects(other.git.commit('posts','sample-post',null,'mine',fields),code('GIT_UNAVAILABLE'));
  assert.equal(other.writes(),0);
});

test('one conditional commit includes image bytes; lost response verifies text and binary; immutable name and missing references rejected',async()=>{
  const f=fixture(),bytes=Buffer.from([0,255,82,73]),name='img-test.webp',body='![alt](./'+name+')';
  await assert.rejects(f.git.commit('posts','sample-post',null,body,fields),code('INVALID_IMAGE'));
  f.lose();const assets=new Map([[name,bytes]]),result=await f.git.commit('posts','sample-post',null,body,fields,assets);
  assert.equal(f.writes(),1);assert.deepEqual(f.files.get('posts/sample-post/'+name),bytes);assert.equal(result.unchanged,true);
  assert.deepEqual(await f.git.getImage!('posts','sample-post',name),bytes);assert.deepEqual(await f.git.listImages!('posts','sample-post'),[name]);
  await assert.rejects(f.git.commit('posts','sample-post',result.revision,body,fields,new Map([[name,Buffer.from('different')]])),code('INVALID_IMAGE'));
  assert.equal(f.writes(),1);
  const retry=await f.git.commit('posts','sample-post',result.revision,body,fields,assets);assert.equal(retry.unchanged,true);assert.equal(f.writes(),1);
});

test('only explicit publish or withdraw can change source status; no body change or missing source',async()=>{
  const f=fixture();
  const initial=await f.git.commit('posts','sample-post',null,'saved',fields);
  await assert.rejects(f.git.commit('posts','sample-post',initial.revision,'saved',{...fields,status:'published'}),code('VALIDATION'));
  await assert.rejects(f.git.commit('posts','sample-post',initial.revision,'changed',{...fields,status:'published'},new Map(),'publish'),code('INVALID_STATUS'));
  const published=await f.git.commit('posts','sample-post',initial.revision,'saved',{...fields,status:'published'},new Map(),'publish');
  assert.match(String(f.files.get(path)),/status: published/);
  const withdrawn=await f.git.commit('posts','sample-post',published.revision,'saved',{...fields,status:'archived'},new Map(),'unpublish');
  assert.notEqual(withdrawn.revision,published.revision);
  assert.match(String(f.files.get(path)),/status: archived/);
  assert.equal(f.writes(),3);
});

test('taxonomy migration uses one guarded Git commit and reconciles response loss',async()=>{
  const f=fixture(true);
  f.files.set(path,serialize('posts','sample-post','body',fields));
  const snapshot=await f.git.taxonomySnapshot!();
  assert.equal(snapshot.categories[0]?.id,'dev');assert.equal(snapshot.entries[0]?.id,'sample-post');
  f.lose();
  const revision=await f.git.commitTaxonomy!(snapshot.head,[{path:'taxonomy/categories.yml',source:'categories:\n  - id: other\n    name: Other\n'},{path,source:serialize('posts','sample-post','body',{...fields,categoryId:'other'})}]);
  assert.equal(revision,'b'.repeat(40));assert.equal(f.writes(),1);
  assert.equal((await f.git.taxonomySnapshot!()).categories[0]?.id,'other');
  await assert.rejects(f.git.commitTaxonomy!(revision,[{path:'.github/workflows/publish.yml',source:'bad'}]),(e:unknown)=>e instanceof ContentError&&e.code==='TAXONOMY_INVALID');
});
