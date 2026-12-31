import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { mediaUrl } from './media-panel';
import type { MediaTarget } from './media-panel';
type Node={type:string;children?:Node[];value?:string;url?:string;alt?:string;identifier?:string;depth?:number;ordered?:boolean;start?:number;lang?:string;title?:string;checked?:boolean};
const flatText=(n:Node):string=>n.value??n.children?.map(flatText).join('')??'';
const str=(v:unknown)=>typeof v==='string'?v:'';
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
function PreviewImage({target,name,alt}:{target:MediaTarget;name:string;alt:string}){
  const src=mediaUrl(target,name),[failed,setFailed]=useState(false);
  return src&&!failed?<img src={src} alt={alt} onError={()=>setFailed(true)}/>:<span className="preview-warning">이미지 확인 필요: {name||'경로 없음'}</span>;
}
function markdown(root:Node,target:MediaTarget){
  const defs=new Map<string,Node>();const walk=(n:Node)=>{if(n.type==='definition'&&n.identifier&&!defs.has(n.identifier))defs.set(n.identifier,n);n.children?.forEach(walk);};walk(root);
  function render(n:Node,key:string):ReactNode {
    const children=n.children?.map((c,i)=>render(c,key+'-'+i));
    switch(n.type){
      case 'root':return children;
      case 'paragraph':return <p key={key}>{children}</p>;
      case 'text':return n.value;
      case 'heading':{const Tag=({1:'h1',2:'h2',3:'h3',4:'h4',5:'h5',6:'h6'} as const)[n.depth as 1|2|3|4|5|6]??'h2';return <Tag key={key}>{children}</Tag>;}
      case 'strong':return <strong key={key}>{children}</strong>;
      case 'emphasis':return <em key={key}>{children}</em>;
      case 'delete':return <del key={key}>{children}</del>;
      case 'inlineCode':return <code key={key}>{n.value}</code>;
      case 'code':return <pre key={key}><code>{n.value}</code></pre>;
      case 'blockquote':return <blockquote key={key}>{children}</blockquote>;
      case 'list':return n.ordered?<ol key={key} start={n.start}>{children}</ol>:<ul key={key}>{children}</ul>;
      case 'listItem':return <li key={key}>{typeof n.checked==='boolean'&&<span aria-label={n.checked?'완료':'미완료'}>{n.checked?'☑ ':'☐ '}</span>}{children}</li>;
      case 'table':{const [head,...rows]=n.children??[];return <table key={key}><thead><tr>{head?.children?.map((c,i)=><th key={i}>{c.children?.map((x,j)=>render(x,key+'-head-'+i+'-'+j))}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.children?.map((c,j)=><td key={j}>{c.children?.map((x,k)=>render(x,key+'-'+i+'-'+j+'-'+k))}</td>)}</tr>)}</tbody></table>;}
      case 'thematicBreak':return <hr key={key}/>;
      case 'break':return <br key={key}/>;
      case 'link':case 'linkReference':return <span key={key} className="preview-link" title={n.url??defs.get(n.identifier??'')?.url}>{children}</span>;
      case 'image':case 'imageReference':{const name=n.url??defs.get(n.identifier??'')?.url??'';return <PreviewImage key={key+name} target={target} name={name} alt={n.alt??''}/>;}
      case 'definition':return null;
      case 'html':return n.value?.replace(/<!--[\s\S]*?-->/g,'').trim()?<span key={key} className="preview-warning">HTML은 미리보기에서 표시하지 않습니다.</span>:null;
      default:return children??null;
    }
  }
  return render(root,'root');
}
export function ContentPreview({target,body,fields,csrf}:{target:MediaTarget;body:string;fields:Record<string,unknown>;csrf:string}){
  const [mobile,setMobile]=useState(false);
  const [tree,setTree]=useState<Node|null>(null),[message,setMessage]=useState('미리보기 준비 중…');
  useEffect(()=>{const abort=new AbortController();const timer=window.setTimeout(async()=>{
    try{const res=await fetch(`/api/content/${target.type}/${encodeURIComponent(target.id)}/preview`,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({body,frontmatter:fields}),signal:abort.signal});if(!res.ok)throw new Error('미리보기를 불러오지 못했습니다.');const data=await res.json() as {tree:Node;hasHtml:boolean};if(!abort.signal.aborted){setTree(data.tree);setMessage(data.hasHtml?'HTML은 안전을 위해 표시하지 않습니다.':'');}}catch{if(!abort.signal.aborted)setMessage('미리보기 연결을 확인하세요.');}
  },300);return ()=>{window.clearTimeout(timer);abort.abort();};},[body,fields,target.type,target.id,csrf]);
  const cover=obj(fields.cover);
  const headings=tree?.children?.filter(n=>n.type==='heading'&&(n.depth===2||n.depth===3))??[];
  const technologies=Array.isArray(fields.technologyVersions)?fields.technologyVersions.map(obj):[],references=Array.isArray(fields.references)?fields.references.map(obj):[];
  return <section className="preview-section" aria-label="게시글 미리보기"><div className="controls preview-toolbar"><strong>미리보기</strong><button className="action-secondary" type="button" aria-pressed={!mobile} onClick={()=>setMobile(false)}>PC</button><button className="action-secondary" type="button" aria-pressed={mobile} onClick={()=>setMobile(true)}>모바일</button></div><p className="meta">현재 편집본 · 공개 전 전체 빌드로 최종 확인</p><div className="preview-frame"><article className={'preview-article'+(mobile?' preview-mobile':'')}><header><p className="preview-category">{str(fields.categoryId)}</p><h1>{str(fields.title)||'제목 없음'}</h1><p className="preview-description">{str(fields.description)}</p></header>{str(cover.src)&&<div className="preview-cover"><PreviewImage key={str(cover.src)} target={target} name={str(cover.src)} alt={str(cover.alt)}/></div>}{str(fields.summary)&&<section className="preview-summary"><h2>핵심 요약</h2><p>{str(fields.summary)}</p></section>}{headings.length>0&&<section className="preview-summary"><h2>목차</h2><ol>{headings.map((h,i)=><li key={i}>{flatText(h)}</li>)}</ol></section>}<div className="prose">{tree&&markdown(tree,target)}{message&&<p role="status" className="preview-warning">{message}</p>}</div>{technologies.length>0&&<section className="preview-extra"><h2>사용한 기술과 버전</h2><dl>{technologies.map((t,i)=><div key={i}><dt>{str(t.name)}</dt><dd>{str(t.version)}</dd></div>)}</dl></section>}{references.length>0&&<section className="preview-extra"><h2>참고 자료</h2><ol>{references.map((r,i)=><li key={i}><span className="preview-link" title={str(r.url)}>{str(r.title)}</span></li>)}</ol></section>}</article></div></section>;
}
