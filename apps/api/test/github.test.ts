import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { config } from './helpers.ts';
import { createGithubIdentity, githubAuthorizationUrl } from '../src/github.ts';
import { CALLBACK_PATH } from '../src/config.ts';
import { randomToken } from '../src/auth-store.ts';

test('authorization URL uses the configured callback and SHA256 PKCE without exposing secret',()=>{
  const state=randomToken(), verifier=randomToken();
  const url=new URL(githubAuthorizationUrl(config,state,verifier));
  assert.equal(url.searchParams.get('redirect_uri'),config.publicOrigin+CALLBACK_PATH);
  assert.equal(url.searchParams.get('state'),state);
  assert.equal(url.searchParams.get('code_challenge'),createHash('sha256').update(verifier).digest('base64url'));
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  assert.equal(url.searchParams.has('client_secret'),false);
});

test('exchange and identity lookup use fixed HTTPS targets, exact PKCE verifier and numeric ID only',async()=>{
  const verifier=randomToken();
  const requests:Array<{url:string;init?:RequestInit}>=[];
  const mocked:typeof fetch=async(input,init)=>{
    requests.push({url:String(input),init});
    return requests.length===1?Response.json({access_token:'fake-token',token_type:'bearer',refresh_token:'not-saved'})
      :Response.json({id:12345,login:'irrelevant',name:'irrelevant'});
  };
  assert.equal(await createGithubIdentity(config,mocked)('fake-code',verifier),'12345');
  assert.deepEqual(requests.map(r=>r.url),['https://github.com/login/oauth/access_token','https://api.github.com/user']);
  const params=new URLSearchParams(String(requests[0]?.init?.body));
  assert.equal(params.get('code_verifier'),verifier);
  assert.equal(params.get('client_secret'),config.githubClientSecret);
  assert.equal(params.get('redirect_uri'),config.publicOrigin+CALLBACK_PATH);
  assert.equal(new Headers(requests[1]?.init?.headers).get('Authorization'),'Bearer fake-token');
  assert.ok(requests.every(r=>r.init?.redirect==='error'&&r.init.signal instanceof AbortSignal));
});

test('GitHub errors, missing bearer token and malformed identity fail closed',async()=>{
  for(const response of [Response.json({error:'invalid_grant'}),Response.json({access_token:'fake',token_type:'invalid'}),
    Response.json({access_token:'fake',token_type:'bearer'},{status:403})]){
    let requests=0;
    const fetcher:typeof fetch=async()=>{requests++; return response;};
    assert.equal(await createGithubIdentity(config,fetcher)('fake-code',randomToken()),null);
    assert.equal(requests,1);
  }
  for(const payload of [{id:'12345'},{id:0},{id:1.1},{}]){
    let requests=0;
    const fetcher:typeof fetch=async()=>++requests===1?Response.json({access_token:'fake',token_type:'bearer'}):Response.json(payload);
    assert.equal(await createGithubIdentity(config,fetcher)('fake-code',randomToken()),null);
  }
});
