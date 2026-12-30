import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet } from 'jose';
import { parseAuthConfig } from '../src/config.ts';
import { createAccessVerifier } from '../src/access.ts';

export const config = parseAuthConfig({
  publicOrigin: 'https://admin.example.test',
  accessIssuer: 'https://example-team.cloudflareaccess.com',
  accessAudience: 'a'.repeat(64),
  allowedEmail: 'owner@example.test',
  githubClientId: 'test-client-id',
  githubClientSecret: 'test-client-secret',
  githubUserId: '12345',
});
export const identity = { subject: 'test-owner-subject', email: config.allowedEmail };
export async function signingFixture() {
  const {publicKey,privateKey} = await generateKeyPair('RS256', {extractable:true});
  const jwk = {...await exportJWK(publicKey), kid:'test-key', alg:'RS256', use:'sig'};
  const verify = createAccessVerifier(config, createLocalJWKSet({ keys:[jwk] }));
  const makeToken = (overrides: Record<string, unknown> = {}, key = privateKey) => {
    const now = Math.floor(Date.now()/1000);
    return new SignJWT({iss:config.accessIssuer, aud:[config.accessAudience], sub:identity.subject,
      email:identity.email, iat:now, nbf:now-1, exp:now+600, ...overrides})
      .setProtectedHeader({alg:'RS256',kid:'test-key'})
      .sign(key);
  };
  return { verify, makeToken };
}
