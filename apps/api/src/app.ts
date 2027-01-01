import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { CALLBACK_PATH } from './config.ts';
import type { AuthConfig } from './config.ts';
import type { AccessIdentity, VerifyAccess } from './access.ts';
import type { GithubIdentity } from './github.ts';
import { githubAuthorizationUrl } from './github.ts';
import { csrfToken, equalToken, FLOW_TTL, SESSION_TTL } from './auth-store.ts';
import { publicationRoutes } from './publication-routes.ts';
import type { PublicationService } from './publication-service.ts';
import { uploadRoutes } from './media-routes.ts';
import { contentRoutes } from './content-routes.ts';
import type { ContentService } from './content-service.ts';
import { taxonomyRoutes } from './taxonomy-routes.ts';
import { TaxonomyService } from './taxonomy-service.ts';
import { dashboard } from './dashboard.ts';
import type { AuthStore } from './auth-store.ts';

export const SESSION_COOKIE = '__Host-admin-session';
export const FLOW_COOKIE = '__Host-admin-oauth';
const cookieOptions = { secure: true, httpOnly: true, sameSite: 'Lax' as const, path: '/' };
const publicGet = (path: string) => path === '/' || path.startsWith('/assets/') || path === '/auth/login' || path === CALLBACK_PATH;

interface AuthDependencies {
  config: AuthConfig;
  verifyAccess: VerifyAccess;
  githubIdentity: GithubIdentity;
  store: AuthStore;
  content?: ContentService;
  publication?: PublicationService;
}

export function createApp(uiDirectory: string, {config, verifyAccess, githubIdentity, store, content, publication}: AuthDependencies) {
  const app = new Hono<{ Variables: { identity: AccessIdentity; session: string } }>();
  app.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Robots-Tag', 'noindex, nofollow');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  });
  app.use('*', async (c, next) => {
    const identity = await verifyAccess(c.req.header('Cf-Access-Jwt-Assertion'));
    if (!identity) return c.json({ code: 'ACCESS_REQUIRED' }, 401);
    c.set('identity', identity);
    if (c.req.method === 'GET' && publicGet(c.req.path)) return next();
    const token = getCookie(c, SESSION_COOKIE);
    if (!token || !store.session(token, identity, config.githubUserId)) return c.json({ code: 'SESSION_REQUIRED' }, 401);
    c.set('session', token);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) &&
        (c.req.header('Origin') !== config.publicOrigin || !equalToken(c.req.header('X-CSRF-Token'), csrfToken(token)))) {
      return c.json({ code: 'CSRF_REJECTED' }, 403);
    }
    return next();
  });

  app.get('/auth/login', (c) => {
    const flow = store.begin(c.get('identity'), getCookie(c, FLOW_COOKIE));
    setCookie(c, FLOW_COOKIE, flow.browser, { ...cookieOptions, maxAge: FLOW_TTL });
    return c.redirect(githubAuthorizationUrl(config, flow.state, flow.verifier), 302);
  });
  app.get(CALLBACK_PATH, async (c) => {
    const identity = c.get('identity');
    const params = new URL(c.req.url).searchParams;
    const state = params.getAll('state');
    const codes = params.getAll('code');
    const browser = getCookie(c, FLOW_COOKIE);
    const verifier = state.length === 1 ? store.consume(state[0], browser, identity) : null;
    // Consume the flow before any network request. Denied callbacks cannot be replayed.
    deleteCookie(c, FLOW_COOKIE, cookieOptions);
    const code = codes[0];
    if (!verifier || params.has('error') || codes.length !== 1 || !code || code.length > 1024) {
      return c.redirect('/?auth=failed', 303);
    }
    const githubId = await githubIdentity(code, verifier);
    if (githubId !== config.githubUserId) return c.redirect('/?auth=failed', 303);
    const token = store.issue(identity, githubId, getCookie(c, SESSION_COOKIE));
    setCookie(c, SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_TTL });
    return c.redirect('/', 303);
  });

  app.get('/api/session', (c) => c.json({ authenticated: true, csrfToken: csrfToken(c.get('session')) }));
  app.post('/auth/logout', (c) => {
    store.revoke(c.get('session'), c.get('identity'));
    deleteCookie(c, SESSION_COOKIE, cookieOptions);
    deleteCookie(c, FLOW_COOKIE, cookieOptions);
    return c.json({ authenticated: false });
  });
  app.get('/api/health', (c) => c.json({ status: 'ok', service: 'blog-admin', stage: '2-7' }));

  app.get('/', async (c) => {
    try { return c.html(await readFile(join(uiDirectory, 'index.html'), 'utf8')); }
    catch { return c.text('관리자 화면 빌드가 없습니다.', 503); }
  });
  app.get('/assets/:file', async (c) => {
    const file = c.req.param('file');
    if (!/^[A-Za-z0-9_-]+\.(?:js|css)$/.test(file)) return c.notFound();
    try {
      const content = await readFile(join(uiDirectory, 'assets', file), 'utf8');
      return c.body(content, 200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8' });
    } catch { return c.notFound(); }
  });
  if (content) {app.route('/api/content',contentRoutes(content,config.githubUserId));if(content.media)app.route('/api/uploads',uploadRoutes(content));}
  if(publication)app.route('/api/publication',publicationRoutes(publication,config.githubUserId));
  if(content&&publication){app.route('/api/taxonomy',taxonomyRoutes(new TaxonomyService(content,publication),config.githubUserId));app.get('/api/dashboard',async c=>c.json(await dashboard(content,publication)));}
  app.notFound((c) => c.json({ code: 'NOT_FOUND', message: '요청한 경로가 없습니다.' }, 404));
  app.onError((_error, c) => c.json({ code: 'INTERNAL_ERROR', message: '요청을 처리할 수 없습니다.' }, 500));
  return app;
}
