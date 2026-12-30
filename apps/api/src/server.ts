import { serve } from '@hono/node-server';
import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 8787);
// 컨테이너에서는 0.0.0.0으로 받고, 밖으로 여는 범위는 compose가 정한다.
const hostname = process.env.HOST ?? '127.0.0.1';

const server = serve({ fetch: createApp({ revision: process.env.REVISION ?? 'local' }).fetch, port, hostname }, () =>
  console.log(`관리자 API 시작: ${port}`),
);

const stop = () => {
  server.close(() => process.exit(0));
  // 끝나지 않는 연결이 있어도 Docker가 강제로 끄기 전에 마친다.
  setTimeout(() => process.exit(0), 8000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
