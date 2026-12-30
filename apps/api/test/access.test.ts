import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateKeyPair, SignJWT } from 'jose';
import { parseAuthConfig } from '../src/config.ts';
import { config, identity, signingFixture } from './helpers.ts';

test('configuration requires exact HTTPS origins, valid audience, owner email and canonical numeric id', () => {
  for (const change of [
    {publicOrigin:'http://admin.example.test'}, {publicOrigin:'https://admin.example.test/path'},
    {accessIssuer:'https://fake.example.test'}, {accessIssuer:'https://example-team.cloudflareaccess.com:8443'},
    {accessAudience:'wrong'}, {allowedEmail:'example.test'}, {githubUserId:'00123'},
    {githubUserId:'9007199254740992'}, {githubClientSecret:''},
  ]) assert.throws(() => parseAuthConfig({...config,...change}));
  assert.equal(parseAuthConfig({...config,allowedEmail:'OWNER@example.test'}).allowedEmail,identity.email);
});

test('verified signature, issuer, audience, email and required time claims only', async () => {
  const {verify,makeToken}=await signingFixture();
  assert.deepEqual(await verify(await makeToken()),identity);
  assert.equal(await verify(undefined),null);
  assert.equal(await verify('malformed'),null);
  const now=Math.floor(Date.now()/1000);
  for (const override of [
    {iss:'https://wrong.cloudflareaccess.com'}, {aud:['wrong']}, {email:'other@example.test'},
    {sub:''}, {email:undefined}, {exp:undefined}, {exp:now-1}, {nbf:now+100},
  ]) assert.equal(await verify(await makeToken(override)),null);
  const wrongKey=(await generateKeyPair('RS256')).privateKey;
  assert.equal(await verify(await makeToken({},wrongKey)),null);
  const hs = await new SignJWT({iss:config.accessIssuer,aud:config.accessAudience,exp:now+100,
    email:identity.email,sub:identity.subject}).setProtectedHeader({alg:'HS256',kid:'test-key'})
    .sign(new Uint8Array(32));
  assert.equal(await verify(hs),null);
});
