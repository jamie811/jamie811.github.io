import { CALLBACK_PATH } from './config.ts';
import type { AuthConfig } from './config.ts';
import { createHash } from 'node:crypto';

export function githubAuthorizationUrl(config: AuthConfig, state: string, verifier: string): string {
  const url = new URL('https://github.com/login/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: config.githubClientId,
    redirect_uri: config.publicOrigin + CALLBACK_PATH,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

export type GithubIdentity = (code: string, verifier: string) => Promise<string | null>;

export function createGithubIdentity(config: AuthConfig, request: typeof fetch = fetch): GithubIdentity {
  return async (code, verifier) => {
    try {
      const response = await request('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'blog-admin' },
        body: new URLSearchParams({
          client_id: config.githubClientId, client_secret: config.githubClientSecret,
          redirect_uri: config.publicOrigin + CALLBACK_PATH, code, code_verifier: verifier,
        }),
        redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return null;
      const data: unknown = await response.json();
      if (!data || typeof data !== 'object' || !('access_token' in data) ||
          typeof data.access_token !== 'string' || !data.access_token || data.access_token.length > 4096 ||
          !('token_type' in data) || typeof data.token_type !== 'string' || data.token_type.toLowerCase() !== 'bearer') return null;
      const user = await request('https://api.github.com/user', {
        headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + data.access_token,
          'User-Agent': 'blog-admin', 'X-GitHub-Api-Version': '2022-11-28' },
        redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (!user.ok) return null;
      const profile: unknown = await user.json();
      if (!profile || typeof profile !== 'object' || !('id' in profile) ||
          typeof profile.id !== 'number' || !Number.isSafeInteger(profile.id) || profile.id <= 0) return null;
      // Neither the GitHub access token nor refresh token is persisted.
      return String(profile.id);
    } catch { return null; }
  };
}
