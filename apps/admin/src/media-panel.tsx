import { useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import { imageFileSchema, inspectBody } from '@blog/shared';
export type MediaTarget={type:'posts'|'projects'|'pages';id:string};
type Item={name:string;width?:number;height?:number;committed:boolean;local:boolean};
type Props={target:MediaTarget;csrf:string;disabled:boolean;version:string|null;body:string;fields:Record<string,unknown>;prepare:()=>Promise<boolean>;onInsert:(name:string,alt:string)=>void;onCover:(name:string,alt:string)=>void;onOg:(name:string)=>void};
const base=(t:MediaTarget)=>`/api/uploads/${t.type}/${encodeURIComponent(t.id)}`;
export const mediaUrl=(target:MediaTarget,name:string)=>imageFileSchema.safeParse(name).success&&name.length<=130?`${base(target)}/${encodeURIComponent(name.replace(/^\.\//,''))}`:null;
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'?v as Record<string,unknown>:{};
async function request<T>(url:string,csrf:string,method='GET',body?:File){
  const response=await fetch(url,{method,credentials:'same-origin',cache:'no-store',headers:{'X-CSRF-Token':csrf,...(body?{'Content-Type':'application/octet-stream'}:{})},body,signal:AbortSignal.timeout(45000)});
  const data=await response.json();if(!response.ok)throw new Error(typeof data?.message==='string'?data.message:'이미지 요청에 실패했습니다.');return data as T;
}
export function MediaPanel({target,csrf,disabled,version,body,fields,prepare,onInsert,onCover,onOg}:Props){
  const [items,setItems]=useState<Item[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[alt,setAlt]=useState(''),[remote,setRemote]=useState(false);
  const path=base(target);
  async function load(){try{const result=await request<{items:Item[];remoteAvailable:boolean}>(path,csrf);setItems(result.items);setRemote(result.remoteAvailable);}catch(e){setMessage(e instanceof Error?e.message:'목록을 읽지 못했습니다.');}}
  useEffect(()=>{void load();},[path,version]);
  const refs=new Set([...inspectBody(body).images.map(x=>x.url),object(fields.cover).src,object(fields.seo).ogImage].filter((v):v is string=>typeof v==='string').map(v=>v.replace(/^\.\//,'')));
  async function upload(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];e.target.value='';if(!file)return;
    const ext=file.name.toLowerCase().split('.').at(-1),format=ext==='jpg'||ext==='jpeg'?'jpeg':ext;
    if(!format||!['jpeg','png','webp'].includes(format)||file.size>10*1024*1024){setMessage('JPG·PNG·WebP 10 MiB 이하 파일을 선택하세요.');return;}
    setBusy(true);setMessage('이미지를 최적화하는 중…');try{if(!await prepare())throw new Error('먼저 편집본 저장 오류를 해결하세요.');const item=await request<Item>(path+'?format='+format,csrf,'POST',file);setItems(previous=>[...previous.filter(v=>v.name!==item.name),item]);setMessage('업로드 완료. 본문에 삽입하거나 표지·OG로 지정하세요.');}catch(e){setMessage(e instanceof Error?e.message:'업로드 실패');}finally{setBusy(false);}
  }
  async function remove(name:string){if(!window.confirm('사용하지 않는 임시 이미지를 목록에서 제거할까요?'))return;setBusy(true);try{if(!await prepare())throw new Error('임시저장 실패');await request(path+'/'+encodeURIComponent(name),csrf,'DELETE');setItems(previous=>previous.filter(v=>v.name!==name));setMessage('목록에서 제거했습니다. 이전 백업 보호를 위해 파일 바이트는 유지됩니다.');}catch(e){setMessage(e instanceof Error?e.message:'제거 실패');}finally{setBusy(false);}}
  return <section className="media-panel" aria-label="이미지 관리"><div className="controls media-heading"><h2>이미지</h2><button type="button" className="action-secondary" disabled={busy||disabled} onClick={()=>void load()}>새로고침</button></div>
    <label>이미지 업로드<input type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" disabled={busy||disabled} onChange={e=>void upload(e)}/></label><p className="meta">JPG·PNG·WebP · 10 MiB 이하 · WebP 변환</p>
    {!remote&&<p className="meta">원격 목록을 확인하지 못한 경우 서버 이미지가 표시됩니다.</p>}
    {message&&<p role="status" className="notice">{message}</p>}
    <label>대체 텍스트<input value={alt} maxLength={200} disabled={busy||disabled} onChange={e=>setAlt(e.target.value)} placeholder="이미지의 내용 설명"/></label>
    {items.length===0?<p className="meta">등록된 이미지 없음</p>:<ul className="media-list">{items.map(item=><li key={item.name}><img src={mediaUrl(target,item.name)??undefined} alt="" loading="lazy"/><div className="media-item-body"><span className="meta">{item.name}</span><p className="meta">{item.committed?'Git 원본':'임시 업로드'} {item.width&&item.height?`· ${item.width} × ${item.height}`:''}</p><div className="controls"><button type="button" className="action-secondary" disabled={disabled||busy||!alt.trim()} onClick={()=>onInsert(item.name,alt.trim())}>본문 삽입</button>{target.type!=='pages'&&<button type="button" className="action-secondary" disabled={disabled||busy||!alt.trim()} onClick={()=>onCover(item.name,alt.trim())}>표지</button>}<button type="button" className="action-secondary" disabled={disabled||busy} onClick={()=>onOg(item.name)}>OG</button>{item.local&&!item.committed&&<button type="button" className="action-secondary" disabled={disabled||busy||refs.has(item.name)} onClick={()=>void remove(item.name)}>제거</button>}</div></div></li>)}</ul>}
    {object(fields.cover).src!==undefined&&<p className="meta">표지: {String(object(fields.cover).src)}</p>}
  </section>;
}
