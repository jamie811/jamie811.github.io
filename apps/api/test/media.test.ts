import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile,readFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import sharp from 'sharp';
import {openContentDatabase,readContentDatabase} from '../src/content-db.ts';
import {ContentService} from '../src/content-service.ts';
import {normalizeImage,imageReferences,maxInput} from '../src/media.ts';
import {createApp,SESSION_COOKIE} from '../src/app.ts';
import {AuthStore,csrfToken} from '../src/auth-store.ts';
import {config,identity,signingFixture} from './helpers.ts';
import {createBackup,restoreBackup} from '../src/backup.ts';
const png=()=>sharp({create:{width:60,height:40,channels:3,background:'#e8590c'}}).png().toBuffer();
test('actual image format, EXIF auto-orientation, resizing, no metadata, malformed and oversized inputs',async()=>{
  const jpeg=await sharp({create:{width:2200,height:600,channels:3,background:'#f1f3f6'}}).jpeg().withMetadata({orientation:6}).toBuffer();
  const rotated=await normalizeImage(jpeg,'jpeg');assert.equal(rotated.width,600);assert.equal(rotated.height,2200);
  const meta=await sharp(rotated.data).metadata();assert.equal(meta.format,'webp');assert.equal(meta.exif,undefined);assert.equal(meta.orientation,undefined);
  const wide=await sharp({create:{width:2400,height:800,channels:3,background:'red'}}).png().toBuffer();assert.equal((await normalizeImage(wide,'png')).width,1920);
  await assert.rejects(normalizeImage(await png(),'jpeg'),/실제 이미지 형식/);
  await assert.rejects(normalizeImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),'png'));
  await assert.rejects(normalizeImage(Buffer.from([137,80,78,71,13,10,26,10]),'png'));
  await assert.rejects(normalizeImage(Buffer.alloc(maxInput+1),'png'),/10 MiB/);
  const huge=await sharp({create:{width:8000,height:6000,channels:3,background:'black'}}).png().toBuffer();await assert.rejects(normalizeImage(huge,'png'));
});
test('image references include cover and OG, ignore fenced examples, reject missing alt and unsafe paths',()=>{
  assert.deepEqual([...imageReferences('![설명][image]\n\n[image]: ./x.webp\n\n```md\n![](ignored.png)\n```',{cover:{src:'cover.jpg',alt:'표지'},seo:{ogImage:'og.png'}})],['x.webp','cover.jpg','og.png']);
  for(const body of ['![](x.png)','![x](../other.png)','![x](https://example.org/photo.png)','![x](x.svg)'])assert.throws(()=>imageReferences(body,{}));
});
test('authenticated media API, real file hash, durable snapshot restore, reference-safe removal and preview',async()=>{
  const root=await mkdtemp(join(tmpdir(),'media-')),db=openContentDatabase(join(root,'admin.sqlite')),store=new AuthStore(':memory:');
  try{
    const service=new ContentService(db,undefined,join(root,'uploads'));const {verify,makeToken}=await signingFixture();
    const app=createApp('/unused',{config,store,verifyAccess:verify,githubIdentity:async()=>null,content:service});
    const session=store.issue(identity,config.githubUserId),access={'Cf-Access-Jwt-Assertion':await makeToken()},signed={...access,Cookie:SESSION_COOKIE+'='+session};
    const mutate={...signed,Origin:config.publicOrigin,'X-CSRF-Token':csrfToken(session)};
    const bytes=await png(),body=new Uint8Array(bytes),uri='/api/uploads/posts/sample-post';
    assert.equal((await app.request(uri)).status,401);
    assert.equal((await app.request(uri,{method:'POST',body,headers:{...signed,'Content-Type':'application/octet-stream'}})).status,403);
    const e=await service.create('posts',{id:'sample-post'},'actor');
    const response=await app.request(uri+'?format=png',{method:'POST',body,headers:{...mutate,'Content-Type':'application/octet-stream'}});assert.equal(response.status,201);
    const result=await response.json() as {name:string;width:number;height:number};assert.equal(result.width,60);assert.equal(result.height,40);
    const file=join(root,'uploads',result.name),actual=await readFile(file);
    assert.equal((await app.request(uri+'/'+result.name)).status,401);
    const image=await app.request(uri+'/'+result.name,{headers:signed});assert.equal(image.headers.get('content-type'),'image/webp');assert.deepEqual(Buffer.from(await image.arrayBuffer()),actual);
    assert.equal((await app.request('/api/uploads/posts/not-other/'+result.name,{headers:signed})).status,404);
    const markdown='![설명](./'+result.name+')';const saved=service.save('posts',e.id,{...e,body:markdown},'actor');
    assert.equal((await app.request(uri+'/'+result.name,{method:'DELETE',headers:mutate})).status,422);
    const preview=await app.request('/api/content/posts/sample-post/preview',{method:'POST',headers:{...mutate,'Content-Type':'application/json'},body:JSON.stringify({body:markdown+'\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n<script>unsafe</script>',frontmatter:saved.frontmatter})});
    assert.equal(preview.status,200);const previewData=await preview.json() as {hasHtml:boolean;tree:{children:{type:string}[]}};assert.equal(previewData.hasHtml,true);assert.ok(previewData.tree.children.some(n=>n.type==='table'));
    const backupRoot=join(root,'backup'),restoreRoot=join(root,'restore'),scratchRoot=join(root,'scratch');for(const p of [backupRoot,restoreRoot,scratchRoot])await mkdir(p);
    const key=randomBytes(32),manifest=await createBackup({dataRoot:root,backupRoot,scratchRoot,key});
    const restored=await restoreBackup(backupRoot,restoreRoot,manifest.id,key);const restoredDb=readContentDatabase(join(restored,'admin.sqlite'));try{assert.equal(restoredDb.prepare('SELECT body FROM drafts').get()?.body,markdown);}finally{restoredDb.close();}
    assert.deepEqual(await readFile(join(restored,'uploads',result.name)),actual);
    await writeFile(file,Buffer.from('tampered'));assert.equal((await app.request(uri+'/'+result.name,{headers:signed})).status,422);await writeFile(file,actual);
    const updated=service.save('posts',e.id,{...saved,body:'removed'},'actor');assert.equal(updated.body,'removed');
    assert.equal((await app.request(uri+'/'+result.name,{method:'DELETE',headers:mutate})).status,200);assert.deepEqual(await readFile(file),actual);
  } finally {db.close();store.close();await rm(root,{recursive:true,force:true});}
});
