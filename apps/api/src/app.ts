import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';

export interface AppOptions {
  /** 이미지를 만든 commit */
  revision: string;
}

/** 로그인(2-2) 전이라 상태 확인만 제공한다. 자세한 상태는 로그인 뒤에만 보여준다. */
export const createApp = ({ revision }: AppOptions) => {
  const app = new Hono();
  app.use(secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }));
  app.use(async (context, next) => {
    await next();
    context.header('Cache-Control', 'no-store');
  });
  app.get('/healthz', (context) => context.json({ status: 'ok', revision }));
  app.notFound((context) => context.json({ code: 'not_found', message: '없는 주소입니다' }, 404));
  app.onError((error, context) => {
    // 요청 내용은 기록하지 않는다.
    console.error(error.name, error.message);
    return context.json({ code: 'internal_error', message: '처리하지 못했습니다' }, 500);
  });
  return app;
};
