import { serve } from '@hono/node-server';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { readAuthConfig } from './config.ts';
import { createAccessVerifier } from './access.ts';
import { createGithubIdentity } from './github.ts';
import { AuthStore } from './auth-store.ts';
import { ContentService } from './content-service.ts';
import { loadContentGit } from './content-git.ts';
import { loadPublicationActions } from './publication-actions.ts';
import { PublicationService } from './publication-service.ts';
import { createPublicObserver } from './public-status.ts';
import { openContentDatabase } from './content-db.ts';

process.umask(0o077);
const config = readAuthConfig(process.env.ADMIN_AUTH_CONFIG ?? '/run/secrets/admin-auth.json');
const store = new AuthStore(process.env.ADMIN_AUTH_DB ?? '/app/data/auth.sqlite');
const contentPath=process.env.ADMIN_CONTENT_DB ?? '/app/data/admin.sqlite';
const contentDb = openContentDatabase(contentPath);
const uiDirectory = fileURLToPath(new URL('../../admin/dist/', import.meta.url));
const gitPath=process.env.ADMIN_CONTENT_GIT_CONFIG ?? '/run/content-git/config.json';
const content=new ContentService(contentDb,loadContentGit(gitPath),join(dirname(contentPath),'uploads'));
const {siteConfig} = await import(new URL('../../web/site.config.mjs',import.meta.url).href) as {siteConfig:{url:string}};
const publication=new PublicationService(content,loadPublicationActions(gitPath),createPublicObserver(siteConfig.url));
const app = createApp(uiDirectory, { config, store, verifyAccess: createAccessVerifier(config), githubIdentity: createGithubIdentity(config), content,publication });
const poll=()=>{void publication.tick().catch(()=>{/* no credential or request data in logs */});};
const poller=setInterval(poll,30000);poller.unref();poll();
// The authenticated listener uses a different port from the bootstrap image.
// A rollback to that image cannot accidentally serve its unauthenticated UI through the tunnel.
const hostname = process.env.ADMIN_BIND === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
const server = serve({ fetch: app.fetch, hostname, port: 3001 });
const health = createServer((req, res) => {
  if (req.method !== 'GET' || req.url !== '/api/health') { res.writeHead(404).end(); return; }
  res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'});
  res.end(JSON.stringify({status:'ok', service:'blog-admin', stage:'2-7'}));
});
health.listen(3000, '127.0.0.1');
let stopping = false;
const shutDown = () => {
  if (stopping) return;
  stopping = true;
  clearInterval(poller);
  health.close();
  server.close(() => { contentDb.close(); store.close(); process.exit(0); });
};
process.once('SIGTERM', shutDown);
process.once('SIGINT', shutDown);
