import { manifestSchema, slugSchema } from '@blog/shared';
import { isRecord } from './content-model.ts';
import type { PublishTarget } from './publication-actions.ts';
const raw='https://raw.githubusercontent.com/jamie811/jamie811.github.io/';
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
export type PublicState={state:'live'|'not-live'|'unknown';releaseCommit?:string;sourceRevision?:string;url?:string;slug?:string;reason?:string};
export type PublicObserver=((target:Pick<PublishTarget,'type'|'id'|'slug'|'previousSlugs'>)=>Promise<PublicState>) & {summary?:()=>Promise<{posts:number;projects:number}|null>};
const publicPath=(type:PublishTarget['type'],slug?:string)=>type==='taxonomy'?'/blog/':type==='page'?'/about/':slug&&slugSchema.safeParse(slug).success?'/'+(type==='post'?'blog':'projects')+'/'+slug+'/':null;
export function createPublicObserver(site:string,request:typeof fetch=fetch):PublicObserver{
  const origin=new URL(site);if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/')throw Error('Invalid public site configuration');
  const fetchGet=(url:URL)=>request(url,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Cache-Control':'no-cache'}});
  const fresh=(url:URL)=>{url.searchParams.set('check',String(Date.now()));return url;};
  async function json(url:URL){const res=await fetchGet(url);if(!res.ok)throw Error('Read failed');const body=await res.text();if(body.length>2*1024*1024)throw Error('Too large');return JSON.parse(body) as unknown;}
  async function page(path:string){const r=await fetchGet(fresh(new URL(path,origin)));await r.body?.cancel();return r.status;}
  let cache:{until:number;value:Promise<{releaseCommit:string;manifest:ReturnType<typeof manifestSchema.parse>}>}|undefined;
  function deployed(){
    if(cache&&cache.until>Date.now())return cache.value;
    const value=(async()=>{
      const release=await json(fresh(new URL('/release.json',origin)));
      if(!isRecord(release)||release.schemaVersion!==1||!sha(release.commit))throw Error('Invalid release');
      const manifest=manifestSchema.parse(await json(new URL(raw+release.commit+'/apps/web/src/content/manifest.json')));
      return {releaseCommit:release.commit,manifest};
    })();
    cache={until:Date.now()+15000,value};return value;
  }
  const observe:PublicObserver=async target=>{
    try{
      const {releaseCommit,manifest}=await deployed();
      const item=manifest.items.find(i=>i.type===target.type&&i.id===target.id);
      if(item?.state==='live'){
        const path=publicPath(target.type,item.slug);
        if(path&&await page(path)===200)return {state:'live',releaseCommit,sourceRevision:item.sourceRevision,url:new URL(path,origin).href,slug:item.slug};
        return {state:'unknown',releaseCommit,sourceRevision:item.sourceRevision,reason:'공개 페이지 응답을 확인하지 못했습니다.'};
      }
      const paths=[...new Set([target.slug,...(target.previousSlugs??[])].map(s=>publicPath(target.type,s)).filter((p):p is string=>p!==null))];
      if(!paths.length||paths.length>21)return {state:'unknown',releaseCommit,reason:'공개 주소 확인 필요'};
      const statuses=await Promise.all(paths.map(page));
      if(statuses.every(s=>s===404))return {state:'not-live',releaseCommit,sourceRevision:item?.sourceRevision};
      return {state:'unknown',releaseCommit,sourceRevision:item?.sourceRevision,reason:'페이지 응답과 배포 기록이 다릅니다.'};
    }catch{return {state:'unknown',reason:'사이트 또는 배포 기록 확인 필요'};}
  };
  observe.summary=async()=>{try{const {manifest}=await deployed();return {posts:manifest.items.filter(x=>x.type==='post'&&x.state==='live').length,projects:manifest.items.filter(x=>x.type==='project'&&x.state==='live').length};}catch{return null;}};
  return observe;
}
