import { createHash } from 'node:crypto';
import { sourceSchemas, slugSchema } from '@blog/shared';
import type { SourcePost, SourceProject, SourcePage } from '@blog/shared';
import { parse, stringify } from 'yaml';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

export const types = ['posts','projects','pages'] as const;
export type ContentType = typeof types[number];
export type Fields = Record<string, unknown>;
export interface Entry { type: ContentType; id: string; body: string; frontmatter: Fields; baseRevision: string | null; version: number; updatedAt: number }
export const isType = (s: string): s is ContentType => types.some(t=>t===s);
export const validId = (type: ContentType, id: unknown): id is string => typeof id === 'string' && slugSchema.safeParse(id).success && (type !== 'pages' || id === 'about');
export const validRevision = (s: unknown): s is string|null => s === null || typeof s === 'string' && /^[0-9a-f]{40}$/.test(s);
export const pathFor = (type: ContentType, id:string) => {
  if (!validId(type,id)) throw new ContentError('INVALID_ID','잘못된 콘텐츠 ID입니다.',400);
  return type+'/'+id+'/index.md';
};
export class ContentError extends Error {
  readonly code: string; readonly status: 400|404|409|413|422|503; readonly details?: unknown;
  constructor(code:string,message:string,status:400|404|409|413|422|503,details?:unknown){super(message);this.code=code;this.status=status;this.details=details;}
}
export const isRecord = (v:unknown): v is Fields => typeof v==='object' && v!==null && !Array.isArray(v) && Object.getPrototypeOf(v)===Object.prototype;
export const maxBody = 512*1024;
export function draftInput(type:ContentType,id:string,input:unknown) {
  if (!isRecord(input) || typeof input.body !== 'string' || !isRecord(input.frontmatter) ||
      input.frontmatter.id !== id || !validId(type,id)) throw new ContentError('INVALID_DRAFT','올바른 콘텐츠 정보를 입력하세요.',400);
  if (Buffer.byteLength(input.body)>maxBody || Buffer.byteLength(JSON.stringify(input.frontmatter))>128*1024) throw new ContentError('DRAFT_TOO_LARGE','편집본 크기 제한을 초과했습니다.',413);
  return { body:input.body, frontmatter:input.frontmatter };
}
export function schemaFields(type:ContentType,fields:Fields):SourcePost|SourceProject|SourcePage{
  const schema=type==='posts'?sourceSchemas.post:type==='projects'?sourceSchemas.project:sourceSchemas.page;
  const result=schema.safeParse(fields);
  if(!result.success) throw new ContentError('VALIDATION','필수 항목 또는 형식을 확인하세요.',422,result.error.issues.map(i=>({field:i.path.join('.'),message:i.message})));
  return result.data as SourcePost|SourceProject|SourcePage;
}
export function serialize(type:ContentType,id:string,body:string,fields:Fields) {
  draftInput(type,id,{body,frontmatter:fields});
  const data=schemaFields(type,fields);
  let invalidHtml=false;
  visit(fromMarkdown(body),'html',node=>{if(node.value.replace(/<!--[\s\S]*?-->/g,'').trim())invalidHtml=true;});
  if(invalidHtml)throw new ContentError('VALIDATION','본문의 HTML 태그는 Markdown이나 코드 블록으로 바꾸세요.',422);
  return '---\n'+stringify(data,{lineWidth:0})+'---\n'+body;
}
export function parseSource(type:ContentType,id:string,source:string){
  const match=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source.replace(/^\uFEFF/,''));
  if(!match) throw new ContentError('INVALID_SOURCE','비공개 Git 원본 형식을 확인하세요.',422);
  try {
    const fields:unknown=parse(match[1]??'',{maxAliasCount:0});
    return draftInput(type,id,{frontmatter:fields,body:source.replace(/^\uFEFF/,'').slice(match[0].length)});
  } catch { throw new ContentError('INVALID_SOURCE','비공개 Git 원본 형식을 확인하세요.',422); }
}
export function blobRevision(source:string|Buffer){const bytes=Buffer.from(source);return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');}
