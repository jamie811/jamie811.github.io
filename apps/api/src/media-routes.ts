import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ContentError } from './content-model.ts';
import { validateTarget } from './content-service.ts';
import type { ContentService } from './content-service.ts';
import { maxInput } from './media.ts';

export function uploadRoutes(service:ContentService){
  const routes=new Hono(),media=service.media!;
  routes.onError((e,c)=>e instanceof ContentError?c.json({code:e.code,message:e.message},e.status):c.json({code:'INTERNAL_ERROR',message:'이미지 처리 실패'},500));
  routes.get('/:type/:id',async c=>c.json(await media.list(validateTarget(c.req.param('type'),c.req.param('id')),c.req.param('id'))));
  routes.get('/:type/:id/:name',async c=>{const image=await media.get(validateTarget(c.req.param('type'),c.req.param('id')),c.req.param('id'),c.req.param('name'));return c.body(new Uint8Array(image.data),200,{'Content-Type':image.type});});
  routes.post('/:type/:id',bodyLimit({maxSize:maxInput,onError:c=>c.json({code:'IMAGE_TOO_LARGE',message:'원본 이미지는 최대 10 MiB입니다.'},413)}),async c=>{
    const type=validateTarget(c.req.param('type'),c.req.param('id')),id=c.req.param('id');
    if(c.req.header('content-type')!=='application/octet-stream')throw new ContentError('INVALID_IMAGE','이미지 요청 형식을 확인하세요.',400);
    return c.json(await media.add(type,id,Buffer.from(await c.req.arrayBuffer()),c.req.query('format')??''),201);
  });
  routes.delete('/:type/:id/:name',c=>{
    const type=validateTarget(c.req.param('type'),c.req.param('id')),id=c.req.param('id');
    if(service.committing.has(type+'/'+id))throw new ContentError('COMMIT_BUSY','Git 저장 중입니다.',409);
    media.remove(type,id,c.req.param('name'));return c.json({removed:true});
  });
  return routes;
}
