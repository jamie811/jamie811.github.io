import { categoriesSchema, tagsSchema } from '@blog/shared';
import { parse, stringify } from 'yaml';
import { createHash } from 'node:crypto';
import { ContentError, isRecord, parseSource, serialize, blobRevision } from './content-model.ts';
import type { ContentType, Fields } from './content-model.ts';
import type { RemoteEntry } from './content-git.ts';

export type TaxonomyKind='categories'|'tags';
export type TaxonomyItem={id:string;name:string;description?:string};
export type TaxonomySnapshot={head:string;categories:TaxonomyItem[];tags:TaxonomyItem[];entries:RemoteEntry[];revisions:Record<TaxonomyKind,string>};
export type TaxonomyChange={kind:TaxonomyKind;operation:'create'|'rename'|'merge'|'delete'|'publish';id:string;name?:string;description?:string;replacement?:string};
export type TaxonomyMember={type:'post'|'project';id:string;sourceBlob:string};
export type TaxonomyFile={path:string;source:string};
const invalid=(message:string)=>new ContentError('TAXONOMY_INVALID',message,422);
const idPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function taxonomyItems(kind:TaxonomyKind,source:string):TaxonomyItem[]{
  try{const data:unknown=parse(source,{maxAliasCount:0});return kind==='categories'?categoriesSchema.parse(data).categories:tagsSchema.parse(data).tags;}catch{throw invalid('Git 분류 문서 형식을 확인하세요.');}
}
export function taxonomyInput(value:unknown):TaxonomyChange{
  if(!isRecord(value)||!['categories','tags'].includes(String(value.kind))||!['create','rename','merge','delete','publish'].includes(String(value.operation))||typeof value.id!=='string'||value.id.length>80||!idPattern.test(value.id))throw invalid('분류 변경 요청을 확인하세요.');
  if(value.name!==undefined&&typeof value.name!=='string'||value.description!==undefined&&typeof value.description!=='string'||value.replacement!==undefined&&(typeof value.replacement!=='string'||value.replacement.length>80||!idPattern.test(value.replacement)))throw invalid('분류 이름과 대체 ID를 확인하세요.');
  return {kind:value.kind as TaxonomyKind,operation:value.operation as TaxonomyChange['operation'],id:value.id,...(typeof value.name==='string'?{name:value.name.trim()}:{}),...(typeof value.description==='string'?{description:value.description.trim()}:{}),...(typeof value.replacement==='string'?{replacement:value.replacement}:{})};
}
export function references(kind:TaxonomyKind,type:ContentType,fields:Fields,id:string){
  return kind==='categories'?type==='posts'&&fields.categoryId===id:type!=='pages'&&Array.isArray(fields.tagIds)&&fields.tagIds.includes(id);
}
export function makeTaxonomyPlan(snapshot:TaxonomySnapshot,change:TaxonomyChange){
  const {kind,operation,id,replacement}=change;
  const originals=snapshot[kind],items=originals.map(x=>({...x}));
  const index=items.findIndex(x=>x.id===id);
  if(operation==='create'){
    if(index>=0)throw invalid('이미 존재하는 분류 ID입니다.');
    items.push({id,name:change.name??'',...(change.description?{description:change.description}:{})});
  }else if(operation==='rename'){
    if(index<0)throw invalid('분류가 없습니다.');
    items[index]={id,name:change.name??'',...(change.description?{description:change.description}:{})};
  }else if(operation!=='publish'){
    if(index<0)throw invalid('분류가 없습니다.');
    if((operation==='merge'||replacement!==undefined)&&(!replacement||replacement===id||!items.some(x=>x.id===replacement)))throw invalid('다른 기존 분류를 대체 대상으로 선택하세요.');
    items.splice(index,1);
  }
  const source=stringify({[kind]:items},{lineWidth:0});
  taxonomyItems(kind,source);
  const changes:TaxonomyFile[]=[],members:TaxonomyMember[]=[],affected:{type:ContentType;id:string;title:string;status:string;revision:string;next?:string}[]=[];
  if(operation!=='publish'&&JSON.stringify(items)===JSON.stringify(originals))throw invalid('변경된 항목이 없습니다.');
  if(operation!=='publish')changes.push({path:'taxonomy/'+kind+'.yml',source});
  for(const entry of snapshot.entries){
    const parsed=parseSource(entry.type,entry.id,entry.source),f=parsed.frontmatter;
    if(!references(kind,entry.type,f,id))continue;
    const remove=operation==='merge'||operation==='delete';
    if(remove&&!replacement)throw invalid('사용 중인 분류는 대체 분류를 선택해야 삭제할 수 있습니다.');
    let next:string|undefined;
    if(remove){
      const updated={...f};
      if(kind==='categories')updated.categoryId=replacement;
      else updated.tagIds=[...new Set((f.tagIds as string[]).map(x=>x===id?replacement:x))];
      next=serialize(entry.type,entry.id,parsed.body,updated);
      changes.push({path:entry.type+'/'+entry.id+'/index.md',source:next});
      if(f.status==='published')members.push({type:entry.type==='posts'?'post':'project',id:entry.id,sourceBlob:blobRevision(next)});
    }
    affected.push({type:entry.type,id:entry.id,title:String(f.title??entry.id),status:String(f.status),revision:entry.revision,...(next?{next}:{})});
  }
  // The existing workflow supports 20 targets, and a bounded display title allows exact UUID lookup.
  const targets=['taxonomy/'+kind,...members.map(m=>m.type+'/'+m.id)].join(', ');
  if(members.length>19||targets.length>180||changes.length>200||changes.reduce((n,x)=>n+Buffer.byteLength(x.source),0)>8*1024*1024)throw invalid('변경 범위가 너무 큽니다. 자동 발행 대신 운영 절차를 검토하세요.');
  const previewId=createHash('sha256').update(JSON.stringify({head:snapshot.head,change,changes,members})).digest('hex');
  return {head:snapshot.head,kind,change,items,source,changes,members,affected,previewId,targets};
}
