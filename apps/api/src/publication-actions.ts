import { createInstallation, privateRepository, readInstallationConfig } from './github-installation.ts';
import { ContentError, isRecord } from './content-model.ts';
import type { PublicationAction } from './content-git.ts';
import type { TaxonomyMember } from './taxonomy-model.ts';
export type PublishTarget={type:'post'|'project'|'page'|'taxonomy';id:string;action:PublicationAction;sourceBlob:string;members?:TaxonomyMember[];slug?:string;previousSlugs?:string[];withdrawPathKnown?:boolean};
export type Run={id:string;status:string;conclusion:string|null};
export type RunJob={name:string;status:string;conclusion:string|null;steps:{name:string;conclusion:string|null}[]};
export type DispatchResult='accepted'|'uncertain'|'rejected';
export interface PublicationActions{
  check():Promise<void>;
  find(target:PublishTarget,id:string,createdAt:number):Promise<Run|null>;
  get(target:PublishTarget,id:string,runId:string):Promise<Run>;
  jobs(runId:string):Promise<RunJob[]>;
  dispatch(target:PublishTarget,revision:string,id:string):Promise<DispatchResult>;
}
const repo='/repos/'+privateRepository;
const workflow=repo+'/actions/workflows/publish.yml';
const unavailable=()=>new ContentError('ACTIONS_UNAVAILABLE','콘텐츠 GitHub App의 Actions 권한과 발행 워크플로를 확인하세요.',503);
const runId=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0?String(value):null;
const validRunId=(id:string)=>/^[1-9][0-9]{0,15}$/.test(id);
const text=(v:unknown)=>typeof v==='string'?v:'';
export const targetText=(target:PublishTarget)=>[target.type+'/'+target.id,...(target.members??[]).map(m=>m.type+'/'+m.id)].join(', ');
export const titleFor=(target:PublishTarget,id:string)=>(target.action==='publish'?'발행':'비공개 전환')+': '+targetText(target)+' '+id;
function readRun(raw:unknown,target:PublishTarget,id:string):Run|null{
  if(!isRecord(raw)||!runId(raw.id)||raw.display_title!==titleFor(target,id)||raw.head_branch!=='main'||raw.event!=='workflow_dispatch'||typeof raw.path!=='string'||!/^\.github\/workflows\/publish\.yml(?:@refs\/heads\/main)?$/.test(raw.path)||typeof raw.status!=='string')return null;
  return {id:runId(raw.id)!,status:raw.status,conclusion:typeof raw.conclusion==='string'?raw.conclusion:null};
}
export function createPublicationActions(config:{appId:string;installationId:string;privateKey:string},request:typeof fetch=fetch):PublicationActions{
  // Separate installation access token from the Contents writer. Never request public repo access.
  const {token,json,response}=createInstallation(config,{actions:'write'},request);
  const call=async(path:string)=>json(path,await token());
  return {
    async check(){const data=await call(workflow);if(!isRecord(data)||data.path!=='.github/workflows/publish.yml'||data.state!=='active')throw unavailable();},
    async find(target,id,createdAt){
      let found:Run|null=null;
      for(let page=1;page<=10;page++){
        const params=new URLSearchParams({branch:'main',event:'workflow_dispatch',created:'>='+new Date(createdAt-60000).toISOString(),per_page:'100',page:String(page)});
        const data=await call(workflow+'/runs?'+params);
        if(!isRecord(data)||!Array.isArray(data.workflow_runs))throw unavailable();
        const matches=data.workflow_runs.map(x=>readRun(x,target,id)).filter((x):x is Run=>x!==null);
        // A duplicate external execution is never silently selected.
        if(matches.length>1||(found&&matches.length>0))throw new ContentError('DUPLICATE_RUN','같은 작업 번호의 실행이 여러 개입니다. Actions에서 확인하세요.',409);
        if(matches[0])found=matches[0];
        if(data.workflow_runs.length<100)return found;
      }
      throw unavailable();
    },
    async get(target,id,rid){
      if(!validRunId(rid))throw unavailable();
      const run=readRun(await call(repo+'/actions/runs/'+rid),target,id);
      if(!run||run.id!==rid)throw unavailable();
      return run;
    },
    async jobs(rid){
      if(!validRunId(rid))throw unavailable();
      const data=await call(repo+'/actions/runs/'+rid+'/jobs?per_page=100&filter=latest');
      if(!isRecord(data)||!Array.isArray(data.jobs)||typeof data.total_count!=='number'||data.total_count>100)throw unavailable();
      return data.jobs.filter(isRecord).map(x=>({name:text(x.name),status:text(x.status),conclusion:typeof x.conclusion==='string'?x.conclusion:null,steps:Array.isArray(x.steps)?x.steps.filter(isRecord).map(s=>({name:text(s.name),conclusion:typeof s.conclusion==='string'?s.conclusion:null})):[]}));
    },
    async dispatch(target,revision,id){
      try{
        const res=await response(workflow+'/dispatches',await token(),'POST',{ref:'main',inputs:{targets:targetText(target),action:target.action,check_only:false,revision,job_id:id}});
        if(res.ok)return 'accepted';
        if([400,401,403,404,422].includes(res.status))return 'rejected';
        return 'uncertain';
      }catch{return 'uncertain';}
    },
  };
}
export function loadPublicationActions(path:string){
  try{const config=readInstallationConfig(path);return config?createPublicationActions(config):undefined;}catch{return undefined;}
}
