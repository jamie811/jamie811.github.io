import { readFileSync } from 'node:fs';

export const CALLBACK_PATH = '/auth/github/callback';

export interface AuthConfig {
  publicOrigin: string;
  accessIssuer: string;
  accessAudience: string;
  allowedEmail: string;
  githubClientId: string;
  githubClientSecret: string;
  githubUserId: string;
}

function field(value: Record<string, unknown>, key: keyof AuthConfig) {
  const result = value[key];
  if (typeof result !== 'string' || !result || result.length > 1024 || result.trim() !== result) {
    throw new Error('Invalid authentication configuration');
  }
  return result;
}

export function parseAuthConfig(value: unknown): AuthConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid authentication configuration');
  const data = value as Record<string, unknown>;
  const config: AuthConfig = {
    publicOrigin: field(data, 'publicOrigin'),
    accessIssuer: field(data, 'accessIssuer'),
    accessAudience: field(data, 'accessAudience'),
    allowedEmail: field(data, 'allowedEmail').toLowerCase(),
    githubClientId: field(data, 'githubClientId'),
    githubClientSecret: field(data, 'githubClientSecret'),
    githubUserId: field(data, 'githubUserId'),
  };
  const origin = new URL(config.publicOrigin);
  const issuer = new URL(config.accessIssuer);
  if (origin.protocol !== 'https:' || origin.origin !== config.publicOrigin || origin.port ||
      issuer.protocol !== 'https:' || issuer.origin !== config.accessIssuer ||
      !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer.hostname) ||
      issuer.port || !/^[a-f0-9]{64}$/.test(config.accessAudience) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.allowedEmail) ||
      !/^[0-9]+$/.test(config.githubUserId) || !Number.isSafeInteger(Number(config.githubUserId)) ||
      Number(config.githubUserId) <= 0 || String(Number(config.githubUserId)) !== config.githubUserId) {
    throw new Error('Invalid authentication configuration');
  }
  return config;
}

export function readAuthConfig(path: string): AuthConfig {
  // Do not include the file contents in startup errors or logs.
  try { return parseAuthConfig(JSON.parse(readFileSync(path, 'utf8'))); }
  catch { throw new Error('Authentication configuration missing or invalid'); }
}
