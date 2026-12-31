import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { categoriesSchema, tagsSchema } from '@blog/shared';
import { ContentError, isRecord, isType, validId, pathFor, parseSource, blobRevision, serialize, schemaFields } from './content-model.ts';
import type { ContentType, Fields } from './content-model.ts';

const repository='jamie811/tech-blog-content';
const api='https://api.github.com';
const version='2026-03-10';
type TreeFile={path:string;sha:string;mode:string;size:number;type:string};
export interface RemoteEntry {type:ContentType;id:string;source:string;revision:string;head:string}
export interface ContentGit {
  list(type:ContentType):Promise<RemoteEntry[]>;
  get(type:ContentType,id:string):Promise<RemoteEntry|null>;
  commit(type:ContentType,id:string,baseRevision:string|null,body:string,fields:Fields):Promise<{revision:string;commit:string;unchanged:boolean}>;
}
type Request=typeof fetch;
const unavailable=()=>new ContentError('GIT_UNAVAILABLE','비공개 Git 연결을 확인하세요. 편집본은 유지됩니다.',503);
const sha=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{40}$/.test(value);
const conflict=(current:RemoteEntry|null)=>new ContentError('GIT_CONFLICT','원본이 변경되었습니다. 비교 후 다시 시도하세요.',409,current?{revision:current.revision,...parseSource(current.type,current.id,current.source)}:null);

export function createContentGit(config:{appId:string;installationId:string;privateKey:string},request:Request=fetch):ContentGit{
  const key=createPrivateKey(config.privateKey);
  if(key.asymmetricKeyType!=='rsa'||!/^\d+$/.test(config.appId)||!/^\d+$/.test(config.installationId))throw unavailable();
  let cached:{value:string;expiry:number}|undefined;
  async function json(path:string,token:string,method='GET',data?:unknown){
    try {
      const res=await request(api+path,{method,redirect:'error',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':version,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(8000)});
      if(!res.ok)throw unavailable();
      return await res.json() as unknown;
    } catch {throw unavailable();}
  }
  async function token(){
    if(cached&&cached.expiry>Date.now()+60000)return cached.value;
    const now=Math.floor(Date.now()/1000);
    const prefix=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT'})).toString('base64url')+'.'+Buffer.from(JSON.stringify({iss:config.appId,iat:now-60,exp:now+540})).toString('base64url');
    const jwt=prefix+'.'+sign('RSA-SHA256',Buffer.from(prefix),key).toString('base64url');
    const data=await json('/app/installations/'+config.installationId+'/access_tokens',jwt,'POST',{repositories:['tech-blog-content'],permissions:{contents:'write'}});
    if(!isRecord(data)||typeof data.token!=='string'||typeof data.expires_at!=='string'||!Number.isFinite(Date.parse(data.expires_at)))throw unavailable();
    const meta=await json('/repos/'+repository,data.token);
    if(!isRecord(meta)||meta.private!==true||meta.full_name!==repository||meta.default_branch!=='main')throw unavailable();
    cached={value:data.token,expiry:Date.parse(data.expires_at)};
    return cached.value;
  }
  const call=async(path:string,method='GET',data?:unknown)=>json('/repos/'+repository+path,await token(),method,data);
  async function snapshot(){
    const ref=await call('/git/ref/heads/main');
    if(!isRecord(ref)||!isRecord(ref.object)||!sha(ref.object.sha))throw unavailable();
    const head=ref.object.sha;
    const commit=await call('/git/commits/'+head);
    if(!isRecord(commit)||!isRecord(commit.tree)||!sha(commit.tree.sha))throw unavailable();
    const tree=await call('/git/trees/'+commit.tree.sha+'?recursive=1');
    if(!isRecord(tree)||tree.truncated!==false||!Array.isArray(tree.tree))throw unavailable();
    return {head,tree:tree.tree.filter(item=>isRecord(item)&&typeof item.path==='string') as TreeFile[]};
  }
  async function readBlob(file:TreeFile):Promise<string>{
    if(file.type!=='blob'||file.mode!=='100644'||!sha(file.sha)||!Number.isSafeInteger(file.size)||file.size>640*1024)throw unavailable();
    const data=await call('/git/blobs/'+file.sha);
    if(!isRecord(data)||data.encoding!=='base64'||typeof data.content!=='string'||data.sha!==file.sha)throw unavailable();
    const bytes=Buffer.from(data.content,'base64');
    if(bytes.length!==file.size)throw unavailable();
    const source=bytes.toString('utf8');
    if(blobRevision(source)!==file.sha)throw unavailable();
    return source;
  }
  async function read(type:ContentType,id:string,file:TreeFile,head:string):Promise<RemoteEntry>{
    const source=await readBlob(file);
    parseSource(type,id,source);
    return {type,id,source,revision:file.sha,head};
  }
  async function taxonomy(tree:TreeFile[],path:string){
    const f=tree.find(x=>x.path===path);
    if(!f)throw new ContentError('VALIDATION','Git 분류 문서를 찾을 수 없습니다.',422);
    try{return parse(await readBlob(f),{maxAliasCount:0}) as unknown;}catch{throw new ContentError('VALIDATION','Git 분류 문서 형식을 확인하세요.',422);}
  }
  async function get(type:ContentType,id:string){
    const {head,tree}=await snapshot(),file=tree.find(f=>f.path===pathFor(type,id));
    return file?read(type,id,file,head):null;
  }
  return {
    get,
    async list(type){
      const {head,tree}=await snapshot();
      const content=tree.flatMap(file=>{
        const [folder,id,name,...rest]=file.path.split('/');
        return folder===type&&isType(folder)&&validId(type,id)&&name==='index.md'&&rest.length===0?[{file,id}]:[];
      });
      if(content.length>200)throw unavailable();
      const result:RemoteEntry[]=[];
      for(let i=0;i<content.length;i+=8) result.push(...await Promise.all(content.slice(i,i+8).map(({file,id})=>read(type,id,file,head))));
      return result;
    },
    async commit(type,id,baseRevision,body,fields){
      const source=serialize(type,id,body,fields), revision=blobRevision(source);
      const path=pathFor(type,id);
      const {head,tree}=await snapshot(),file=tree.find(f=>f.path===path);
      const current=file?await read(type,id,file,head):null;
      if(current?.revision===revision)return {revision,commit:head,unchanged:true};
      if((current?.revision??null)!==baseRevision)throw conflict(current);
      const parsed=schemaFields(type,fields);
      const previous=current?parseSource(type,id,current.source).frontmatter:null;
      if((previous?previous.status:'draft')!==parsed.status)throw new ContentError('VALIDATION','발행 상태 변경은 후속 단계에서 지원합니다.',422);
      if(previous&&previous.createdAt!==fields.createdAt)throw new ContentError('VALIDATION','기존 작성일은 변경할 수 없습니다.',422);
      if('slug' in parsed){
        const candidate=parsed;
        const names=new Set([candidate.slug,...candidate.previousSlugs]);
        if(previous?.status==='published'&&previous.slug!==candidate.slug&&!candidate.previousSlugs.includes(String(previous.slug)))throw new ContentError('VALIDATION','발행한 글의 이전 slug를 이전 주소에 추가하세요.',422);
        const files=tree.filter(x=>new RegExp('^'+type+'/[a-z0-9-]+/index\\.md$').test(x.path)&&x.path!==path);
        if(files.length>200)throw unavailable();
        for(let i=0;i<files.length;i+=8){
          const others=await Promise.all(files.slice(i,i+8).map(async f=>parseSource(type,f.path.split('/')[1]!,await readBlob(f)).frontmatter));
          for(const item of others){
            const aliases=Array.isArray(item.previousSlugs)?item.previousSlugs:[];
            if([item.slug,...aliases].some(v=>typeof v==='string'&&names.has(v)))throw new ContentError('VALIDATION','이미 사용 중인 slug 또는 이전 주소입니다.',422);
          }
        }
        if(type==='posts'){
          const categories=categoriesSchema.safeParse(await taxonomy(tree,'taxonomy/categories.yml'));
          if(!categories.success||!categories.data.categories.some(c=>c.id===('categoryId' in candidate?candidate.categoryId:undefined)))throw new ContentError('VALIDATION','존재하는 카테고리 ID를 입력하세요.',422);
        }
        const tags=tagsSchema.safeParse(await taxonomy(tree,'taxonomy/tags.yml'));
        if(!tags.success||candidate.tagIds.some(id=>!tags.data.tags.some(t=>t.id===id)))throw new ContentError('VALIDATION','존재하는 태그 ID를 입력하세요.',422);
        if(candidate.relatedPosts.some(id=>!tree.some(f=>f.path==='posts/'+id+'/index.md')))throw new ContentError('VALIDATION','관련 글 ID를 확인하세요.',422);
      }
      // GitHub verifies expectedHeadOid atomically; no force update or partial commit.
      try {
        const result=await json('/graphql',await token(),'POST',{query:'mutation Change($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',variables:{input:{branch:{repositoryNameWithOwner:repository,branchName:'main'},expectedHeadOid:head,message:{headline:'content: save '+type+'/'+id},fileChanges:{additions:[{path,contents:Buffer.from(source).toString('base64')}]}}}});
        if(isRecord(result)&&!result.errors&&isRecord(result.data)&&isRecord(result.data.createCommitOnBranch)&&isRecord(result.data.createCommitOnBranch.commit)&&sha(result.data.createCommitOnBranch.commit.oid)){
          return {revision,commit:result.data.createCommitOnBranch.commit.oid,unchanged:false};
        }
      } catch { /* Read back after an uncertain response instead of blindly retrying. */ }
      const after=await get(type,id);
      if(after?.revision===revision)return {revision,commit:after.head,unchanged:true};
      if((after?.revision??null)!==baseRevision)throw conflict(after);
      throw unavailable();
    },
  };
}
export function loadContentGit(path:string):ContentGit|undefined{
  try {
    const raw:unknown=JSON.parse(readFileSync(path,'utf8'));
    if(!isRecord(raw)||typeof raw.appId!=='string'||typeof raw.installationId!=='string'||typeof raw.privateKey!=='string')return undefined;
    return createContentGit({appId:raw.appId,installationId:raw.installationId,privateKey:raw.privateKey});
  } catch {return undefined;}
}
