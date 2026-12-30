import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Hono } from 'hono';

export function createApp(uiDirectory: string) {
  const app = new Hono();
  app.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Robots-Tag', 'noindex, nofollow');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  });
  app.get('/api/health', (c) => c.json({ status: 'ok', service: 'blog-admin', stage: '2-1' }));
  app.get('/', async (c) => {
    try { return c.html(await readFile(join(uiDirectory, 'index.html'), 'utf8')); }
    catch { return c.text('관리자 화면 빌드가 없습니다.', 503); }
  });
  app.get('/assets/:file', async (c) => {
    const file = c.req.param('file');
    // Serve only the built JS/CSS assets, not arbitrary files or folders.
    if (!/^[A-Za-z0-9_-]+\.(?:js|css)$/.test(file)) return c.notFound();
    try {
      const content = await readFile(join(uiDirectory, 'assets', file), 'utf8');
      return c.body(content, 200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8' });
    } catch { return c.notFound(); }
  });
  app.notFound((c) => c.json({ code: 'NOT_FOUND', message: '요청한 경로가 없습니다.' }, 404));
  app.onError((_error, c) => c.json({ code: 'INTERNAL_ERROR', message: '요청을 처리할 수 없습니다.' }, 500));
  return app;
}
