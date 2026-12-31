import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ContentError } from './content-model.ts';
import { validateTarget } from './content-service.ts';
import type { PublicationService } from './publication-service.ts';
export function publicationRoutes(service:PublicationService,actor:string){
  const routes=new Hono();
  routes.use('*',bodyLimit({maxSize:8192,onError:c=>c.json({code:'TOO_LARGE',message:'요청 크기를 초과했습니다.'},413)}));
  routes.onError((e,c)=>e instanceof ContentError?c.json({code:e.code,message:e.message,details:e.details},e.status):c.json({code:'INTERNAL_ERROR',message:'발행 요청을 처리하지 못했습니다.'},500));
  async function json(req:{json:()=>Promise<unknown>}){try{return await req.json();}catch{throw new ContentError('INVALID_JSON','요청 형식을 확인하세요.',400);}}
  routes.get('/jobs',c=>c.json({jobs:service.list(),configured:!!service.actions}));
  routes.get('/jobs/:id',c=>c.json(service.get(c.req.param('id'))));
  routes.get('/status/:type/:id',async c=>c.json(await service.status(validateTarget(c.req.param('type'),c.req.param('id')),c.req.param('id'))));
  routes.post('/request/:type/:id',async c=>c.json(await service.start(validateTarget(c.req.param('type'),c.req.param('id')),c.req.param('id'),await json(c.req),actor),202));
  routes.post('/jobs/:id/retry',async c=>c.json(await service.retry(c.req.param('id'),await json(c.req),actor),202));
  routes.post('/jobs/:id/cancel',c=>c.json(service.cancel(c.req.param('id'),actor)));
  routes.post('/jobs/:id/recheck',async c=>c.json(await service.recheck(c.req.param('id'),actor)));
  return routes;
}
