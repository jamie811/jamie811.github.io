import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { AccessIdentity } from './access.ts';

export const FLOW_TTL = 10 * 60;
export const SESSION_TTL = 7 * 24 * 60 * 60;
export const randomToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export const validToken = (token: unknown): token is string => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
export const csrfToken = (session: string) => createHash('sha256').update('blog-admin-csrf-v1:').update(session).digest('base64url');

export function equalToken(a: string | undefined, b: string | undefined): boolean {
  return validToken(a) && validToken(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export class AuthStore {
  readonly db: DatabaseSync;
  private readonly clock: () => number;

  constructor(path: string, clock: () => number = () => Math.floor(Date.now() / 1000)) {
    this.clock = clock;
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=3000;
      PRAGMA trusted_schema=OFF;
      CREATE TABLE IF NOT EXISTS oauth_flow (
        state_hash TEXT PRIMARY KEY, browser_hash TEXT NOT NULL UNIQUE,
        subject TEXT NOT NULL, email TEXT NOT NULL,
        verifier TEXT NOT NULL, expires INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS oauth_flow_expiry ON oauth_flow(expires);
      CREATE TABLE IF NOT EXISTS auth_session (
        token_hash TEXT PRIMARY KEY, subject TEXT NOT NULL, email TEXT NOT NULL,
        github_id TEXT NOT NULL, expires INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS auth_session_expiry ON auth_session(expires);
    `);
  }

  private cleanup(now: number) {
    this.db.prepare('DELETE FROM oauth_flow WHERE expires <= ?').run(now);
    this.db.prepare('DELETE FROM auth_session WHERE expires <= ?').run(now);
  }

  begin(identity: AccessIdentity, previousBrowser?: string) {
    const now = this.clock();
    this.cleanup(now);
    if (validToken(previousBrowser)) this.db.prepare('DELETE FROM oauth_flow WHERE browser_hash = ?').run(tokenHash(previousBrowser));
    const state = randomToken(), browser = randomToken(), verifier = randomToken();
    this.db.prepare('INSERT INTO oauth_flow VALUES (?, ?, ?, ?, ?, ?)').run(
      tokenHash(state), tokenHash(browser), identity.subject, identity.email, verifier, now + FLOW_TTL);
    return { state, browser, verifier };
  }

  consume(state: string | undefined, browser: string | undefined, identity: AccessIdentity): string | null {
    if (!validToken(state) || !validToken(browser)) return null;
    const now = this.clock();
    this.cleanup(now);
    // A DELETE RETURNING is a single statement: even parallel callbacks cannot consume twice.
    const row = this.db.prepare(`DELETE FROM oauth_flow
      WHERE state_hash = ? AND browser_hash = ? AND subject = ? AND email = ? AND expires > ?
      RETURNING verifier`).get(tokenHash(state), tokenHash(browser), identity.subject, identity.email, now);
    return typeof row?.verifier === 'string' ? row.verifier : null;
  }

  issue(identity: AccessIdentity, githubId: string, prior?: string): string {
    const now = this.clock();
    this.cleanup(now);
    if (validToken(prior)) this.revoke(prior, identity);
    const token = randomToken();
    this.db.prepare('INSERT INTO auth_session VALUES (?, ?, ?, ?, ?)').run(
      tokenHash(token), identity.subject, identity.email, githubId, now + SESSION_TTL);
    return token;
  }

  session(token: string | undefined, identity: AccessIdentity, githubId: string): boolean {
    if (!validToken(token)) return false;
    const now = this.clock();
    this.cleanup(now);
    return !!this.db.prepare('SELECT 1 FROM auth_session WHERE token_hash = ? AND subject = ? AND email = ? AND github_id = ? AND expires > ?')
      .get(tokenHash(token), identity.subject, identity.email, githubId, now);
  }

  revoke(token: string, identity: AccessIdentity): void {
    if (validToken(token)) this.db.prepare('DELETE FROM auth_session WHERE token_hash = ? AND subject = ? AND email = ?')
      .run(tokenHash(token), identity.subject, identity.email);
  }

  close() { this.db.close(); }
}
