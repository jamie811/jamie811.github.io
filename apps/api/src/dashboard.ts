import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isRecord } from './content-model.ts';
import type { ContentService } from './content-service.ts';
import type { PublicationService } from './publication-service.ts';
const date=(v:unknown):v is string=>typeof v==='string'&&v.length<=32&&Number.isFinite(Date.parse(v));
export async function backupStatus(path='/run/backup-status/backup-status.json'){
  try{
    const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      const info=await file.stat();if(!info.isFile()||info.size>4096)return null;
      const data:unknown=JSON.parse(await file.readFile('utf8'));
      if(!isRecord(data)||(data.result!=='ok'&&data.result!=='failed')||!(data.lastSuccess===null||date(data.lastSuccess))||!date(data.attemptAt))return null;
      return {lastSuccess:data.lastSuccess,result:data.result,attemptAt:data.attemptAt};
    }finally{await file.close();}
  }catch{return null;}
}
export async function dashboard(content:ContentService,publication:PublicationService,path?:string){
  const [posts,projects,published,backup]=await Promise.all([content.list('posts'),content.list('projects'),publication.observe.summary?.()??null,backupStatus(path)]);
  const all=[...posts.items,...projects.items],counts={draft:0,published:0,archived:0,dirty:0};
  for(const item of all){
    const status=item.frontmatter.status;if(status==='draft'||status==='published'||status==='archived')counts[status]++;
    if(item.dirty)counts.dirty++;
  }
  const ready=posts.gitStatus==='connected'&&projects.gitStatus==='connected';
  const grouped=content.db.prepare("SELECT status,count(*) AS total FROM jobs WHERE kind IN ('publication','taxonomy-publication') GROUP BY status").all();
  const count=(status:string)=>Number(grouped.find(x=>x.status===status)?.total??0);
  // Return only fixed action metadata, never actor identifiers, draft bodies or credentials.
  const activity=content.db.prepare('SELECT action,target,result,created_at AS createdAt FROM audit_events ORDER BY id DESC LIMIT 12').all();
  return {counts,complete:ready,published,backup,jobs:{active:count('queued')+count('running'),failed:count('failed')},activity};
}
