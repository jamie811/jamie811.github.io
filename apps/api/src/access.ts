import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { JWTVerifyGetKey } from 'jose';
import type { AuthConfig } from './config.ts';

export interface AccessIdentity { subject: string; email: string }
export type VerifyAccess = (token: string | undefined) => Promise<AccessIdentity | null>;

export function createAccessVerifier(config: AuthConfig, keys?: JWTVerifyGetKey): VerifyAccess {
  const keySet = keys ?? createRemoteJWKSet(new URL('/cdn-cgi/access/certs', config.accessIssuer), {
    timeoutDuration: 4000, cooldownDuration: 30000, cacheMaxAge: 300000,
  });
  return async (token) => {
    if (!token || token.length > 16384) return null;
    try {
      const { payload } = await jwtVerify(token, keySet, {
        algorithms: ['RS256'],
        issuer: config.accessIssuer,
        audience: config.accessAudience,
        requiredClaims: ['iss', 'aud', 'exp', 'sub', 'email'],
        clockTolerance: 0,
      });
      if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 512 ||
          typeof payload.email !== 'string' || payload.email.toLowerCase() !== config.allowedEmail) return null;
      return { subject: payload.sub, email: config.allowedEmail };
    } catch {
      // Unavailable keys, invalid claims and forged tokens are all fail-closed.
      return null;
    }
  };
}
