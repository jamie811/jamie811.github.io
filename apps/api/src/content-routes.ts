import { Hono } from 'hono';
import { markdownToMdast } from 'satteri';
import { bodyLimit } from 'hono/body-limit';
import { randomUUID } from 'node:crypto';
import { markdownFeatures, inspectBody } from '@blog/shared';
import { ContentError, draftInput } from './content-model.ts';
import { ContentService, validateTarget } from './content-service.ts';

export function contentRoutes(service:ContentService,actor:string){
  const routes=new Hono();
  routes.use('*',bodyLimit({maxSize:768*1024,onError:c=>c.json({code:'DRAFT_TOO_LARGE',message:'편집본 크기 제한을 초과했습니다.',requestId:randomUUID()},413)}));
  routes.onError((e,c)=>{
    if(e instanceof ContentError)return c.json({code:e.code,message:e.message,details:e.details,requestId:randomUUID()},e.status);
    return c.json({code:'INTERNAL_ERROR',message:'요청을 처리할 수 없습니다.',requestId:randomUUID()},500);
  });
  const json=async(req:{json:()=>Promise<unknown>})=>{try{return await req.json();}catch{throw new ContentError('INVALID_JSON','요청 형식을 확인하세요.',400);}};
  routes.get('/:type',async c=>c.json(await service.list(validateTarget(c.req.param('type')))));
  routes.post('/:type',async c=>c.json(await service.create(validateTarget(c.req.param('type')),await json(c.req),actor),201));
  routes.get('/:type/:id',async c=>c.json(await service.detail(validateTarget(c.req.param('type'),c.req.param('id')),c.req.param('id'))));
  routes.put('/:type/:id/draft',async c=>c.json(service.save(validateTarget(c.req.param('type'),c.req.param('id')),c.req.param('id'),await json(c.req),actor)));
  routes.post('/:type/:id/preview',async c=>{const type=validateTarget(c.req.param('type'),c.req.param('id')), data=draftInput(type,c.req.param('id'),await json(c.req));return c.json({tree:markdownToMdast(data.body,{features:{gfm:markdownFeatures.gfm,smartPunctuation:markdownFeatures.smartypants}}),hasHtml:inspectBody(data.body).hasHtml});});
  routes.post('/:type/:id/commit',async c=>c.json(await service.commit(validateTarget(c.req.param('type'),c.req.param('id')),c.req.param('id'),await json(c.req),actor)));
  routes.post('/:type/:id/rebase',async c=>c.json(await service.rebase(validateTarget(c.req.param('type'),c.req.param('id')),c.req.param('id'),await json(c.req),actor)));
  return routes;
}
