import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ContentError } from './content-model.ts';
import type { TaxonomyService } from './taxonomy-service.ts';
export function taxonomyRoutes(service:TaxonomyService,actor:string){
  const routes=new Hono();
  routes.use('*',bodyLimit({maxSize:8192,onError:c=>c.json({code:'TOO_LARGE',message:'요청 크기를 초과했습니다.'},413)}));
  routes.onError((e,c)=>e instanceof ContentError?c.json({code:e.code,message:e.message,details:e.details},e.status):c.json({code:'INTERNAL_ERROR',message:'분류 변경 결과를 확인하세요. 재발행 전 Git 원본을 확인하세요.'},500));
  async function body(req:{json:()=>Promise<unknown>}){try{return await req.json();}catch{throw new ContentError('INVALID_JSON','요청 형식을 확인하세요.',400);}}
  routes.get('/',async c=>c.json(await service.list()));
  routes.post('/changes/preview',async c=>c.json(await service.preview(await body(c.req))));
  routes.post('/changes',async c=>c.json(await service.apply(await body(c.req),actor),202));
  return routes;
}
