import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ContentError, isRecord } from './content-model.ts';

export const privateRepository='jamie811/tech-blog-content';
export const githubApi='https://api.github.com';
export const apiVersion='2026-03-10';
export type InstallationConfig={appId:string;installationId:string;privateKey:string};
export function readInstallationConfig(path:string):InstallationConfig|undefined{
  try{
    const value:unknown=JSON.parse(readFileSync(path,'utf8'));
    if(isRecord(value)&&typeof value.appId==='string'&&typeof value.installationId==='string'&&typeof value.privateKey==='string')return {appId:value.appId,installationId:value.installationId,privateKey:value.privateKey};
  }catch{/* no credentials in logs */}
}
export function createInstallation(config:InstallationConfig,permissions:{contents:'write'}|{actions:'write'},request:typeof fetch=fetch){
  const unavailable=()=>new ContentError('GIT_UNAVAILABLE','비공개 Git 연결 또는 App 권한을 확인하세요.',503);
  const key=createPrivateKey(config.privateKey);
  if(key.asymmetricKeyType!=='rsa'||!/^\d+$/.test(config.appId)||!/^\d+$/.test(config.installationId))throw unavailable();
  let cached:{value:string;expiry:number}|undefined,issuing:Promise<string>|undefined;
  async function response(path:string,token:string,method='GET',data?:unknown){
    const res=await request(githubApi+path,{method,redirect:'error',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':apiVersion,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(8000)});
    return res;
  }
  async function json(path:string,token:string,method='GET',data?:unknown){
    try{const res=await response(path,token,method,data);if(!res.ok)throw unavailable();return await res.json() as unknown;}catch{throw unavailable();}
  }
  async function issue(){
    const now=Math.floor(Date.now()/1000);
    const prefix=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT'})).toString('base64url')+'.'+Buffer.from(JSON.stringify({iss:config.appId,iat:now-60,exp:now+540})).toString('base64url');
    const jwt=prefix+'.'+sign('RSA-SHA256',Buffer.from(prefix),key).toString('base64url');
    const data=await json('/app/installations/'+config.installationId+'/access_tokens',jwt,'POST',{repositories:['tech-blog-content'],permissions});
    if(!isRecord(data)||typeof data.token!=='string'||!data.token||typeof data.expires_at!=='string'||!Number.isFinite(Date.parse(data.expires_at)))throw unavailable();
    const meta=await json('/repos/'+privateRepository,data.token);
    if(!isRecord(meta)||meta.private!==true||meta.full_name!==privateRepository||meta.default_branch!=='main')throw unavailable();
    cached={value:data.token,expiry:Date.parse(data.expires_at)};
    return cached.value;
  }
  async function token(){
    if(cached&&cached.expiry>Date.now()+60000)return cached.value;
    if(!issuing)issuing=issue().finally(()=>{issuing=undefined;});
    return issuing;
  }
  return {token,json,response};
}
