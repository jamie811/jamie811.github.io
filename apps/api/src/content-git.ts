import { createInstallation, privateRepository as repository, readInstallationConfig } from './github-installation.ts';
import { parse } from 'yaml';
import { imageName, imageReferences, maxInput, maxCommitMedia } from './media.ts';
import { categoriesSchema, tagsSchema } from '@blog/shared';
import { ContentError, isRecord, isType, validId, pathFor, parseSource, blobRevision, serialize, schemaFields } from './content-model.ts';
import type { ContentType, Fields } from './content-model.ts';
import { taxonomyItems } from './taxonomy-model.ts';
import type { TaxonomySnapshot, TaxonomyFile } from './taxonomy-model.ts';

type TreeFile={path:string;sha:string;mode:string;size:number;type:string};
export interface RemoteEntry {type:ContentType;id:string;source:string;revision:string;head:string}
export type PublicationAction='publish'|'unpublish';
export interface ContentGit {
  list(type:ContentType):Promise<RemoteEntry[]>;
  taxonomySnapshot?():Promise<TaxonomySnapshot>;
  commitTaxonomy?(head:string,files:TaxonomyFile[]):Promise<string>;
  get(type:ContentType,id:string):Promise<RemoteEntry|null>;
  listImages?(type:ContentType,id:string):Promise<string[]>;
  getImage?(type:ContentType,id:string,name:string):Promise<Buffer|null>;
  commit(type:ContentType,id:string,baseRevision:string|null,body:string,fields:Fields,assets?:Map<string,Buffer>,intent?:PublicationAction):Promise<{revision:string;commit:string;unchanged:boolean}>;
}
type Request=typeof fetch;
const unavailable=()=>new ContentError('GIT_UNAVAILABLE','비공개 Git 연결을 확인하세요. 편집본은 유지됩니다.',503);
const sha=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{40}$/.test(value);
const conflict=(current:RemoteEntry|null)=>new ContentError('GIT_CONFLICT','원본이 변경되었습니다. 비교 후 다시 시도하세요.',409,current?{revision:current.revision,...parseSource(current.type,current.id,current.source)}:null);

export function createContentGit(config:{appId:string;installationId:string;privateKey:string},request:Request=fetch):ContentGit{
  const {json,token}=createInstallation(config,{contents:'write'},request);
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
  async function readBytes(file:TreeFile,limit:number):Promise<Buffer>{
    if(file.type!=='blob'||file.mode!=='100644'||!sha(file.sha)||!Number.isSafeInteger(file.size)||file.size>limit)throw unavailable();
    const data=await call('/git/blobs/'+file.sha);
    if(!isRecord(data)||data.encoding!=='base64'||typeof data.content!=='string'||data.sha!==file.sha)throw unavailable();
    const bytes=Buffer.from(data.content,'base64');
    if(bytes.length!==file.size)throw unavailable();
    if(blobRevision(bytes)!==file.sha)throw unavailable();
    return bytes;
  }
  async function readBlob(file:TreeFile):Promise<string>{
    const bytes=await readBytes(file,640*1024),source=bytes.toString('utf8');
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
    async taxonomySnapshot(){
      const {head,tree}=await snapshot();
      const readTax=async(kind:'categories'|'tags')=>{
        const file=tree.find(f=>f.path==='taxonomy/'+kind+'.yml');if(!file)throw unavailable();
        return {items:taxonomyItems(kind,await readBlob(file)),revision:file.sha};
      };
      const files=tree.filter(f=>/^(posts|projects)\/[a-z0-9-]+\/index\.md$/.test(f.path));
      if(files.length>400)throw unavailable();
      const entries:RemoteEntry[]=[];
      for(let i=0;i<files.length;i+=8)entries.push(...await Promise.all(files.slice(i,i+8).map(f=>{const [type,id]=f.path.split('/');if(!isType(type!)||!validId(type!,id))throw unavailable();return read(type!,id!,f,head);})));
      const categories=await readTax('categories'),tags=await readTax('tags');
      return {head,categories:categories.items,tags:tags.items,entries,revisions:{categories:categories.revision,tags:tags.revision}};
    },
    async commitTaxonomy(head,files){
      if(!sha(head)||!files.length||files.length>200||new Set(files.map(f=>f.path)).size!==files.length||files.filter(f=>/^taxonomy\/(categories|tags)\.yml$/.test(f.path)).length!==1||files.some(f=>!(/^(posts|projects)\/[a-z0-9-]+\/index\.md$/.test(f.path)||/^taxonomy\/(categories|tags)\.yml$/.test(f.path))))throw new ContentError('TAXONOMY_INVALID','변경 경로를 확인하세요.',422);
      try{
        const result=await json('/graphql',await token(),'POST',{query:'mutation Change($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',variables:{input:{branch:{repositoryNameWithOwner:repository,branchName:'main'},expectedHeadOid:head,message:{headline:'content: update taxonomy'},fileChanges:{additions:files.map(f=>({path:f.path,contents:Buffer.from(f.source).toString('base64')}))}}}});
        if(isRecord(result)&&!result.errors&&isRecord(result.data)&&isRecord(result.data.createCommitOnBranch)&&isRecord(result.data.createCommitOnBranch.commit)&&sha(result.data.createCommitOnBranch.commit.oid))return result.data.createCommitOnBranch.commit.oid;
      }catch{/* reconcile without overwriting */}
      const current=await snapshot();
      if(files.every(f=>current.tree.some(t=>t.path===f.path&&t.sha===blobRevision(f.source)&&t.mode==='100644'&&t.type==='blob')))return current.head;
      throw new ContentError('TAXONOMY_CONFLICT','Git 원본이 변경되었거나 저장 결과를 확인하지 못했습니다. 다시 조회하세요.',409);
    },
    async listImages(type,id){
      const {tree}=await snapshot(),prefix=type+'/'+id+'/';
      return tree.filter(f=>f.path.startsWith(prefix)&&f.mode==='100644'&&f.type==='blob'&&f.size<=maxInput&&imageName(f.path.slice(prefix.length))).map(f=>f.path.slice(prefix.length)).slice(0,200);
    },
    async getImage(type,id,name){
      if(!validId(type,id)||!imageName(name))return null;
      const {tree}=await snapshot(),file=tree.find(f=>f.path===type+'/'+id+'/'+name);
      return file?readBytes(file,maxInput):null;
    },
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
    async commit(type,id,baseRevision,body,fields,assets=new Map(),intent){
      const source=serialize(type,id,body,fields), revision=blobRevision(source);
      const path=pathFor(type,id);
      const {head,tree}=await snapshot(),file=tree.find(f=>f.path===path);
      const current=file?await read(type,id,file,head):null;
      if(current?.revision!==revision&&(current?.revision??null)!==baseRevision)throw conflict(current);
      const names=imageReferences(body,fields), prefix=type+'/'+id+'/';
      const additions:{path:string;contents:string}[]=[];
      let total=0;
      for(const [name,bytes] of assets){
        if(!names.has(name)||!imageName(name)||!Buffer.isBuffer(bytes))throw new ContentError('INVALID_IMAGE','잘못된 이미지 저장 요청입니다.',422);
        total+=bytes.length;if(total>maxCommitMedia)throw new ContentError('INVALID_IMAGE','이미지 저장 크기 한도를 초과했습니다.',422);
      }
      for(const name of names){
        const existing=tree.find(f=>f.path===prefix+name),bytes=assets.get(name);
        if(existing){
          if(existing.type!=='blob'||existing.mode!=='100644'||existing.size>maxInput||!sha(existing.sha)||(bytes&&existing.sha!==blobRevision(bytes)))throw new ContentError('INVALID_IMAGE','원격 이미지가 변경되었거나 허용 형식이 아닙니다. 이미지는 덮어쓰지 않습니다.',422);
        }else if(bytes)additions.push({path:prefix+name,contents:bytes.toString('base64')});
        else throw new ContentError('INVALID_IMAGE','참조한 이미지 파일을 찾을 수 없습니다: '+name,422);
      }
      if(current?.revision===revision&&additions.length===0)return {revision,commit:head,unchanged:true};
      if((current?.revision??null)!==baseRevision)throw conflict(current);
      const parsed=schemaFields(type,fields);
      const previous=current?parseSource(type,id,current.source).frontmatter:null;
      if(intent){
        const desired=intent==='publish'?'published':'archived';
        if(!current||!previous||!['publish','unpublish'].includes(intent)||(intent==='unpublish'&&type==='pages')||parsed.status!==desired||serialize(type,id,parseSource(type,id,current.source).body,{...previous,status:desired})!==source||assets.size)throw new ContentError('INVALID_STATUS','저장한 원본의 상태만 변경할 수 있습니다.',422);
      }else if((previous?previous.status:'draft')!==parsed.status)throw new ContentError('VALIDATION','발행 상태 변경은 발행 요청에서만 가능합니다.',422);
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
        const result=await json('/graphql',await token(),'POST',{query:'mutation Change($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',variables:{input:{branch:{repositoryNameWithOwner:repository,branchName:'main'},expectedHeadOid:head,message:{headline:'content: '+(intent??'save')+' '+type+'/'+id},fileChanges:{additions:[{path,contents:Buffer.from(source).toString('base64')},...additions]}}}});
        if(isRecord(result)&&!result.errors&&isRecord(result.data)&&isRecord(result.data.createCommitOnBranch)&&isRecord(result.data.createCommitOnBranch.commit)&&sha(result.data.createCommitOnBranch.commit.oid)){
          return {revision,commit:result.data.createCommitOnBranch.commit.oid,unchanged:false};
        }
      } catch { /* Read back after an uncertain response instead of blindly retrying. */ }
      const verified=await snapshot();
      const afterFile=verified.tree.find(f=>f.path===path),after=afterFile?await read(type,id,afterFile,verified.head):null;
      const imagesMatch=[...names].every(name=>{const f=verified.tree.find(x=>x.path===prefix+name);const bytes=assets.get(name);return f?.type==='blob'&&f.mode==='100644'&&f.size<=maxInput&&(!bytes||f.sha===blobRevision(bytes));});
      if(after?.revision===revision&&imagesMatch)return {revision,commit:after.head,unchanged:true};
      if((after?.revision??null)!==baseRevision)throw conflict(after);
      throw unavailable();
    },
  };
}
export function loadContentGit(path:string):ContentGit|undefined{
  try{
    const config=readInstallationConfig(path);
    return config?createContentGit(config):undefined;
  }catch{return undefined;}
}
