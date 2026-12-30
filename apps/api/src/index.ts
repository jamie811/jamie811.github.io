import { serve } from '@hono/node-server';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';

const uiDirectory = fileURLToPath(new URL('../../admin/dist/', import.meta.url));
const app = createApp(uiDirectory);
// No host port is published by Compose. Only this container's network can reach it.
const hostname = process.env.ADMIN_BIND === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
const server = serve({ fetch: app.fetch, hostname, port: 3000 });
const shutDown = () => { server.close(() => process.exit(0)); };
process.once('SIGTERM', shutDown);
process.once('SIGINT', shutDown);
