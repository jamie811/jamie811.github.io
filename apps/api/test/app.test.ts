import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp, FLOW_COOKIE, SESSION_COOKIE } from '../src/app.ts';
import { AuthStore, csrfToken, SESSION_TTL, FLOW_TTL, tokenHash, randomToken } from '../src/auth-store.ts';
import { config, identity, signingFixture } from './helpers.ts';
import { CALLBACK_PATH } from '../src/config.ts';

const {verify,makeToken}=await signingFixture();
const token=await makeToken();
const otherSubject=await makeToken({sub:'different-access-subject'});
const access={'Cf-Access-Jwt-Assertion':token};

function fixture(dir = '/unused', githubId:string|null=config.githubUserId) {
  let now=Math.floor(Date.now()/1000), exchanges=0;
  const store=new AuthStore(':memory:',()=>now);
  const app=createApp(dir,{config,store,verifyAccess:verify,githubIdentity:async(code,verifier)=>{
    assert.equal(code,'test-code');
    assert.match(verifier,/^[A-Za-z0-9_-]{43}$/);
    exchanges++;
    return githubId;
  }});
  return {app,store,advance:(seconds:number)=>{now+=seconds;},exchanges:()=>exchanges};
}

function cookie(res: Response, name: string): string {
  const line = res.headers.getSetCookie().find((value)=>value.startsWith(name+'='));
  assert.ok(line);
  const value = line.slice(name.length+1).split(';')[0];
  assert.ok(value);
  return value;
}
function cookieHeader(name:string,value:string) { return name+'='+value; }
async function begin(f:ReturnType<typeof fixture>) {
  const res=await f.app.request('/auth/login',{headers:access});
  assert.equal(res.status,302);
  const url=new URL(res.headers.get('location')??'');
  assert.equal(url.origin,'https://github.com');
  assert.equal(url.searchParams.get('client_id'),config.githubClientId);
  assert.equal(url.searchParams.get('redirect_uri'),config.publicOrigin+CALLBACK_PATH);
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  assert.match(url.searchParams.get('code_challenge')??'',/^[A-Za-z0-9_-]{43}$/);
  assert.doesNotMatch(res.headers.get('location')??'',/test-client-secret/);
  const state=url.searchParams.get('state');
  assert.ok(state);
  const browser=cookie(res,FLOW_COOKIE);
  assert.match(res.headers.get('set-cookie')??'',/HttpOnly/i);
  assert.match(res.headers.get('set-cookie')??'',/Secure/i);
  assert.match(res.headers.get('set-cookie')??'',/SameSite=Lax/i);
  return {browser,state};
}
async function complete(f:ReturnType<typeof fixture>,flow:Awaited<ReturnType<typeof begin>>, jwt=token, state=flow.state) {
  return f.app.request(CALLBACK_PATH+'?code=test-code&state='+encodeURIComponent(state),{headers:{
    'Cf-Access-Jwt-Assertion':jwt, Cookie:cookieHeader(FLOW_COOKIE,flow.browser),
  }});
}

test('no Access assertion, forged assertion and spoofed email are denied on every route',async()=>{
  const f=fixture();
  try {
    for(const path of ['/','/assets/index.js','/api/health','/api/session','/auth/login',CALLBACK_PATH,'/api/content/posts']) {
      for(const headers of [{},{'Cf-Access-Authenticated-User-Email':identity.email},{'Cf-Access-Jwt-Assertion':'fake'}]) {
        assert.equal((await f.app.request(path,{headers})).status,401);
      }
    }
  } finally {f.store.close();}
});

test('valid Access alone does not authorize API or mutations, and responses are not cached',async()=>{
  const f=fixture();
  try {
    for(const path of ['/api/health','/api/session','/api/content/posts']) {
      const response=await f.app.request(path,{headers:access});
      assert.equal(response.status,401);
      assert.equal(response.headers.get('cache-control'),'no-store');
      assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');
      assert.match(response.headers.get('content-security-policy')??'',/frame-ancestors 'none'/);
    }
    assert.equal((await f.app.request('/auth/logout',{method:'POST',headers:access})).status,401);
  } finally {f.store.close();}
});

test('owner logs in using one-time OAuth state, sets secure cookie and authorizes session',async()=>{
  const f=fixture();
  try {
    const flow=await begin(f);
    const callback=await complete(f,flow);
    assert.equal(callback.status,303);
    assert.equal(callback.headers.get('location'),'/');
    const session=cookie(callback,SESSION_COOKIE);
    const set=callback.headers.getSetCookie().find(x=>x.startsWith(SESSION_COOKIE+'='))??'';
    for(const flag of [/Secure/i,/HttpOnly/i,/SameSite=Lax/i,/Path=\//i,/Max-Age=604800/i]) assert.match(set,flag);
    assert.doesNotMatch(set,/Domain=/i);
    const row=f.store.db.prepare('SELECT token_hash, github_id FROM auth_session').get();
    assert.equal(row?.token_hash,tokenHash(session));
    assert.equal(row?.github_id,config.githubUserId);
    const h={...access,Cookie:cookieHeader(SESSION_COOKIE,session)};
    const response=await f.app.request('/api/session',{headers:h});
    assert.deepEqual(await response.json(),{authenticated:true,csrfToken:csrfToken(session)});
    assert.equal((await f.app.request('/api/health',{headers:h})).status,200);
    assert.equal((await f.app.request('/api/content/posts',{headers:h})).status,404);
    assert.equal((await f.app.request('/api/session',{headers:{...h,'Cf-Access-Jwt-Assertion':otherSubject}})).status,401);
    assert.equal((await f.app.request('/api/session',{headers:{Cookie:h.Cookie}})).status,401);
    assert.equal((await complete(f,flow)).headers.get('location'),'/?auth=failed');
    assert.equal(f.exchanges(),1);
  } finally {f.store.close();}
});

test('wrong or missing state, wrong browser, different Access subject, expired flow and repeated state fail',async()=>{
  const f=fixture();
  try {
    let flow=await begin(f);
    for(const [wrong,jwt,state] of [
      [flow,token,randomToken()],
      [{...flow,browser:randomToken()},token,flow.state],
      [flow,otherSubject,flow.state],
    ] as const) {
      assert.equal((await complete(f,wrong,jwt,state)).headers.get('location'),'/?auth=failed');
    }
    const missing=await f.app.request(CALLBACK_PATH+'?code=test-code',{headers:access});
    assert.equal(missing.headers.get('location'),'/?auth=failed');
    const duplicate=await f.app.request(CALLBACK_PATH+'?code=test-code&state='+flow.state+'&state='+flow.state,{headers:{
      ...access,Cookie:cookieHeader(FLOW_COOKIE,flow.browser)}});
    assert.equal(duplicate.headers.get('location'),'/?auth=failed');
    f.advance(FLOW_TTL);
    assert.equal((await complete(f,flow)).headers.get('location'),'/?auth=failed');
    assert.equal(f.exchanges(),0);
    flow=await begin(f);
    assert.equal((await complete(f,flow)).headers.get('location'),'/');
  } finally {f.store.close();}
});

test('GitHub non-owner or provider error cannot issue a session',async()=>{
  for(const id of ['99999',null]){
    const f=fixture('/unused',id);
    try {
      const flow=await begin(f), result=await complete(f,flow);
      assert.equal(result.headers.get('location'),'/?auth=failed');
      assert.equal(result.headers.getSetCookie().some(x=>x.startsWith(SESSION_COOKIE+'=')),false);
      assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM auth_session').get()?.n,0);
      assert.equal((await complete(f,flow)).headers.get('location'),'/?auth=failed');
      assert.equal(f.exchanges(),1);
    } finally {f.store.close();}
  }
});

test('logout requires exact Origin and matching CSRF token, revokes session and clears cookie',async()=>{
  const f=fixture();
  try {
    const session=cookie(await complete(f,await begin(f)),SESSION_COOKIE);
    const base={...access,Cookie:cookieHeader(SESSION_COOKIE,session)};
    for(const headers of [base,{...base,Origin:'https://other.example.test','X-CSRF-Token':csrfToken(session)},
      {...base,Origin:config.publicOrigin,'X-CSRF-Token':randomToken()}]){
      assert.equal((await f.app.request('/auth/logout',{method:'POST',headers})).status,403);
    }
    assert.equal((await f.app.request('/auth/logout',{method:'GET',headers:base})).status,404);
    assert.equal((await f.app.request('/api/session',{headers:base})).status,200);
    const out=await f.app.request('/auth/logout',{method:'POST',headers:{...base,Origin:config.publicOrigin,'X-CSRF-Token':csrfToken(session)}});
    assert.equal(out.status,200);
    assert.match(out.headers.get('set-cookie')??'',/Max-Age=0/);
    assert.equal((await f.app.request('/api/session',{headers:base})).status,401);
  } finally {f.store.close();}
});

test('session expiration, reissue and persistence across DB close',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'auth-db-test-'));
  let now=1700000000;
  try {
    const path=join(dir,'auth.sqlite');
    let store=new AuthStore(path,()=>now);
    const first=store.issue(identity,config.githubUserId);
    const second=store.issue(identity,config.githubUserId,first);
    assert.notEqual(first,second);
    assert.equal(store.session(first,identity,config.githubUserId),false);
    store.close();
    store=new AuthStore(path,()=>now);
    assert.equal(store.session(second,identity,config.githubUserId),true);
    assert.equal(store.session(second,identity,'999'),false);
    now+=SESSION_TTL;
    assert.equal(store.session(second,identity,config.githubUserId),false);
    store.close();
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('only Access-authenticated users can obtain login UI and built assets; arbitrary files denied', async () => {
  const dir = await mkdtemp(join(tmpdir(),'admin-ui-'));
  const f=fixture(dir);
  try {
    assert.equal((await f.app.request('/',{headers:access})).status,503);
    await mkdir(join(dir,'assets'));
    await writeFile(join(dir,'index.html'),'<html lang="ko">test</html>');
    await writeFile(join(dir,'assets','main-123.js'),'console.log("ok")');
    await writeFile(join(dir,'assets','style-123.css'),'body{}');
    await writeFile(join(dir,'private.txt'),'not public');
    assert.match(await (await f.app.request('/',{headers:access})).text(),/lang="ko"/);
    for(const path of ['/assets/main-123.js','/assets/style-123.css']) {
      assert.equal((await f.app.request(path,{headers:access})).status,200);
      assert.equal((await f.app.request(path)).status,401);
    }
    for (const path of ['/assets/not-found.js','/assets/..%2fprivate.txt','/assets/%2E%2E%2Findex.html','/assets/private.txt']) {
      assert.equal((await f.app.request(path,{headers:access})).status,404);
    }
    const session=cookie(await complete(f, await begin(f)),SESSION_COOKIE);
    assert.equal((await f.app.request('/private.txt',{headers:{...access,Cookie:cookieHeader(SESSION_COOKIE,session)}})).status,404);
  } finally {f.store.close();await rm(dir,{recursive:true,force:true});}
});
