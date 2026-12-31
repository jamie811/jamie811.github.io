import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { imageFileSchema, inspectBody } from '@blog/shared';
import { ContentError, isRecord } from './content-model.ts';
import type { ContentType, Fields } from './content-model.ts';
import type { ContentGit } from './content-git.ts';

export const maxInput = 10 * 1024 * 1024;
export const maxOutput = 2 * 1024 * 1024;
export const maxCommitMedia = 6 * 1024 * 1024;
const maxImages = 20;
const maxFiles = 2000;
const maxPixels = 40_000_000;
const invalid = (message: string) => new ContentError('INVALID_IMAGE', message, 422);
export const imageName = (value: unknown) => typeof value === 'string' && value.length <= 128 && imageFileSchema.safeParse(value).success && !value.startsWith('./');
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
export function imageReferences(body: string, fields: Fields): Set<string> {
  const names = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== 'string' || !imageName(value.replace(/^\.\//, ''))) throw invalid('이미지는 같은 콘텐츠 폴더의 JPG·PNG·WebP 파일만 사용할 수 있습니다.');
    names.add(value.replace(/^\.\//, ''));
  };
  for (const {url, alt} of inspectBody(body).images) {
    if (!alt.trim()) throw invalid('본문 이미지에 대체 텍스트를 입력하세요.');
    add(url);
  }
  if (isRecord(fields.cover) && fields.cover.src !== undefined) {
    if (typeof fields.cover.alt !== 'string' || !fields.cover.alt.trim()) throw invalid('표지 이미지에 대체 텍스트를 입력하세요.');
    add(fields.cover.src);
  }
  if (isRecord(fields.seo) && fields.seo.ogImage !== undefined) add(fields.seo.ogImage);
  if (names.size > maxImages) throw invalid('한 콘텐츠에 이미지 참조는 최대 20개입니다.');
  return names;
}
let processing = false;
function format(bytes: Buffer): 'jpeg'|'png'|'webp'|null {
  if (bytes.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))) return 'jpeg';
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'webp';
  return null;
}
export async function normalizeImage(bytes: Buffer, expected: string) {
  if (!bytes.length || bytes.length > maxInput) throw new ContentError('IMAGE_TOO_LARGE','원본 이미지는 최대 10 MiB입니다.',413);
  if (!format(bytes) || format(bytes)!==expected) throw invalid('확장자와 실제 이미지 형식이 일치하는 JPG·PNG·WebP만 허용합니다.');
  if(processing) throw new ContentError('IMAGE_BUSY','다른 이미지 처리 중입니다. 잠시 후 다시 시도하세요.',409);
  processing=true;
  try {
    const pipeline=sharp(bytes,{limitInputPixels:maxPixels,failOn:'warning',pages:1});
    const meta=await pipeline.metadata();
    if(meta.format!==expected || !meta.width || !meta.height || meta.width*meta.height>maxPixels || (meta.pages??1)>1) throw invalid('이미지 해상도 또는 애니메이션 형식을 확인하세요.');
    const {data,info}=await pipeline.autoOrient().resize({width:1920,height:4096,fit:'inside',withoutEnlargement:true}).webp({quality:80}).toBuffer({resolveWithObject:true});
    if(data.length>maxOutput) throw invalid('변환 후 이미지가 2 MiB를 초과합니다. 작은 이미지로 다시 시도하세요.');
    return {data,width:info.width,height:info.height};
  } catch(e) { if(e instanceof ContentError)throw e;throw invalid('손상된 이미지 또는 허용 해상도를 초과한 이미지입니다.'); }
  finally { processing=false; }
}
interface UploadRow {id:string; file_name:string; sha256:string; width:number; height:number; committed_at:number|null}
export interface MediaItem {name:string; width?:number; height?:number; committed:boolean; local:boolean}
export class MediaService {
  readonly db:DatabaseSync;readonly directory:string;readonly git:ContentGit|undefined;
  constructor(db:DatabaseSync,directory:string,git?:ContentGit){this.db=db;this.directory=directory;this.git=git;}
  rows(type:ContentType,id:string) {return this.db.prepare('SELECT id,file_name,sha256,width,height,committed_at FROM uploads WHERE content_type=? AND content_id=? ORDER BY rowid').all(type,id) as unknown as UploadRow[];}
  read(row:UploadRow):Buffer {
    if (!imageName(row.file_name))throw invalid('저장된 이미지 이름 오류');
    try {
      const fd=openSync(join(this.directory,row.file_name),constants.O_RDONLY|constants.O_NOFOLLOW);
      try {const stat=fstatSync(fd);if(!stat.isFile()||stat.size>maxOutput)throw invalid('이미지 파일 형식 오류');const bytes=readFileSync(fd);if(sha256(bytes)!==row.sha256)throw invalid('이미지 무결성 확인 실패');return bytes;}
      finally {closeSync(fd);}
    }catch(e){if(e instanceof ContentError)throw e;throw invalid('로컬 이미지 파일을 읽을 수 없습니다.');}
  }
  async add(type:ContentType,id:string,bytes:Buffer,expected:string):Promise<MediaItem> {
    if(!this.db.prepare('SELECT 1 FROM drafts WHERE content_type=? AND content_id=?').get(type,id))throw new ContentError('NOT_FOUND','편집본을 먼저 임시저장하세요.',404);
    if(this.rows(type,id).length>=maxImages || readdirSync(this.directory).length>=maxFiles)throw invalid('이미지 저장 한도에 도달했습니다.');
    const result=await normalizeImage(bytes,expected);
    // The transformation yields: recheck quotas while no other synchronous write can interleave.
    if(this.rows(type,id).length>=maxImages || readdirSync(this.directory).length>=maxFiles)throw invalid('이미지 저장 한도에 도달했습니다.');
    const key=randomUUID(),name=`img-${key}.webp`;
    writeFileSync(join(this.directory,name),result.data,{flag:'wx',mode:0o600});
    // Immutable file is durable before the DB reference exists; never overwrite/delete in this phase.
    const fd=openSync(join(this.directory,name),'r');try {fsyncSync(fd);}finally {closeSync(fd);}
    const dirFd=openSync(this.directory,'r');try{fsyncSync(dirFd);}finally{closeSync(dirFd);}
    this.db.prepare('INSERT INTO uploads(id,content_type,content_id,file_name,sha256,width,height) VALUES (?,?,?,?,?,?,?)').run(key,type,id,name,sha256(result.data),result.width,result.height);
    return {name,width:result.width,height:result.height,committed:false,local:true};
  }
  async list(type:ContentType,id:string){
    const items=new Map<string,MediaItem>();
    let remoteAvailable=false;
    if(this.git?.listImages)try{for(const name of await this.git.listImages(type,id))items.set(name,{name,committed:true,local:false});remoteAvailable=true;}catch{/* local list remains usable */}
    for(const r of this.rows(type,id))items.set(r.file_name,{name:r.file_name,width:r.width,height:r.height,committed:r.committed_at!==null||items.has(r.file_name),local:true});
    return {items:[...items.values()],remoteAvailable};
  }
  async get(type:ContentType,id:string,name:string){
    if(!imageName(name))throw new ContentError('NOT_FOUND','이미지가 없습니다.',404);
    const r=this.rows(type,id).find(x=>x.file_name===name);
    if(r)return {data:this.read(r),type:'image/webp'};
    const bytes=await this.git?.getImage?.(type,id,name);
    if(!bytes)throw new ContentError('NOT_FOUND','이미지가 없습니다.',404);
    const expected=name.endsWith('.webp')?'webp':name.endsWith('.png')?'png':'jpeg';
    if(format(bytes)!==expected)throw invalid('원격 이미지 파일 형식이 일치하지 않습니다.');
    const meta=await sharp(bytes,{limitInputPixels:maxPixels,failOn:'warning',pages:1}).metadata().catch(()=>{throw invalid('원격 이미지 형식을 확인하세요.');});
    if(!meta.width||!meta.height||meta.width*meta.height>maxPixels||(meta.pages??1)>1)throw invalid('원격 이미지 해상도를 확인하세요.');
    return {data:bytes,type:'image/'+expected};
  }
  assets(type:ContentType,id:string,names:Set<string>){
    const result=new Map<string,Buffer>();let size=0;
    for(const r of this.rows(type,id))if(names.has(r.file_name)){
      const bytes=this.read(r);size+=bytes.length;if(size>maxCommitMedia)throw invalid('Git 저장할 로컬 이미지 합계는 최대 6 MiB입니다.');result.set(r.file_name,bytes);
    }
    return result;
  }
  markCommitted(type:ContentType,id:string,names:Iterable<string>){for(const name of names)this.db.prepare('UPDATE uploads SET committed_at=COALESCE(committed_at,?) WHERE content_type=? AND content_id=? AND file_name=?').run(Date.now(),type,id,name);}
  remove(type:ContentType,id:string,name:string){
    const row=this.rows(type,id).find(r=>r.file_name===name);
    if(!row||row.committed_at!==null)throw invalid('아직 Git에 저장되지 않은 이미지에서만 제거할 수 있습니다.');
    const draft=this.db.prepare('SELECT body,frontmatter_json FROM drafts WHERE content_type=? AND content_id=?').get(type,id);
    if(!draft||imageReferences(String(draft.body),JSON.parse(String(draft.frontmatter_json))).has(name))throw invalid('본문·표지·OG 이미지의 참조를 먼저 제거하고 임시저장하세요.');
    this.db.prepare('DELETE FROM uploads WHERE content_type=? AND content_id=? AND file_name=? AND committed_at IS NULL').run(type,id,name);
    // Retain the bytes for snapshots already running and explicit future cleanup.
  }
}
