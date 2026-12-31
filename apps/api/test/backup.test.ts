import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openContentDatabase, readContentDatabase } from '../src/content-db.ts';
import { createBackup, pruneBackups, restoreBackup, retainedIds, validateManifest } from '../src/backup.ts';

const sha = (data: string) => createHash('sha256').update(data).digest('hex');
const key = randomBytes(32);
const marker = 'PRIVATE_SYNTHETIC_DRAFT_MARKER';
async function fixture() {
  const root = await mkdtemp(join(tmpdir(),'blog-backup-test-'));
  const dataRoot=join(root,'data'), backupRoot=join(root,'backup'), scratchRoot=join(root,'scratch'), restoreRoot=join(root,'restore'), configRoot=join(root,'config');
  for (const path of [dataRoot,backupRoot,scratchRoot,restoreRoot,configRoot]) await mkdir(path);
  const db=openContentDatabase(join(dataRoot,'admin.sqlite'));
  db.prepare('INSERT INTO drafts VALUES (?,?,?,?,?,?,?)').run('posts','test-post',marker,'{"title":"합성"}',null,1,123);
  db.prepare('INSERT INTO uploads VALUES (?,?,?,?,?,?,?,?)').run('img','posts','test-post','sample.webp',sha('fake image'),1,1,null);
  await writeFile(join(dataRoot,'uploads','sample.webp'),'fake image');
  await writeFile(join(dataRoot,'uploads','unreferenced.webp'),'do not include');
  await writeFile(join(dataRoot,'auth.sqlite'),'DO_NOT_BACKUP_AUTH');
  for (const name of ['compose.yml','compose.tunnel.yml','compose.backup.yml','deploy.sh','backup.sh']) await writeFile(join(configRoot,name),'synthetic config');
  await writeFile(join(configRoot,'other.secret'),'DO_NOT_BACKUP_KEY');
  return {root,dataRoot,backupRoot,scratchRoot,restoreRoot,configRoot,key,db,async close(){db.close(); await rm(root,{recursive:true,force:true});}};
}

test('online WAL backup, encrypted objects, restore DB/upload/config, exclude auth and orphan files',async()=>{
  const f=await fixture();
  try {
    // Keep a live WAL connection and a committed edit while the backup reads it.
    f.db.prepare('UPDATE drafts SET version=2 WHERE content_id=?').run('test-post');
    const manifest=await createBackup(f);
    assert.equal(manifest.files.length,7);
    assert.deepEqual(manifest.files.filter(x=>x.type==='upload').map(x=>x.name),['sample.webp']);
    const dir=join(f.backupRoot,manifest.id);
    for (const name of await readdir(dir)) {
      const encrypted=await readFile(join(dir,name));
      assert(!encrypted.includes(Buffer.from(marker)));
      assert(!encrypted.includes(Buffer.from('fake image')));
    }
    assert.deepEqual(await readdir(f.scratchRoot),[]);
    const destination=await restoreBackup(f.backupRoot,f.restoreRoot,manifest.id,key);
    const restored=readContentDatabase(join(destination,'admin.sqlite'));
    assert.deepEqual({...restored.prepare('SELECT body,version FROM drafts').get()},{body:marker,version:2});
    restored.close();
    assert.equal(await readFile(join(destination,'uploads','sample.webp'),'utf8'),'fake image');
    assert.deepEqual(await readdir(join(destination,'uploads')),['sample.webp']);
    assert.deepEqual((await readdir(join(destination,'config'))).sort(),['backup.sh','compose.backup.yml','compose.tunnel.yml','compose.yml','deploy.sh']);
    await assert.rejects(restoreBackup(f.backupRoot,f.restoreRoot,manifest.id,key),/already exists/);
    assert.equal(f.db.prepare('SELECT version FROM drafts').get()?.version,2);
  } finally { await f.close(); }
});

test('wrong key and tampered object fail closed; no partially restored data',async()=>{
  const f=await fixture();
  try {
    const manifest=await createBackup(f);
    await assert.rejects(restoreBackup(f.backupRoot,f.restoreRoot,manifest.id,randomBytes(32)));
    assert.deepEqual(await readdir(f.restoreRoot),[]);
    const object=join(f.backupRoot,manifest.id,manifest.files[0]!.object);
    const b=await readFile(object); b[15]=b[15]!^1; await writeFile(object,b);
    await assert.rejects(restoreBackup(f.backupRoot,f.restoreRoot,manifest.id,key));
    assert.deepEqual(await readdir(f.restoreRoot),[]);
    await assert.rejects(restoreBackup(f.backupRoot,f.restoreRoot,'../escape',key),/Invalid backup ID/);
  } finally { await f.close(); }
});

test('missing or changed image prevents publication; prior verified backup remains',async()=>{
  const f=await fixture();
  try {
    const prior=await createBackup(f);
    await writeFile(join(f.dataRoot,'uploads','sample.webp'),'changed');
    await assert.rejects(createBackup(f),/hash or size mismatch/);
    await rm(join(f.dataRoot,'uploads','sample.webp'));
    await assert.rejects(createBackup(f));
    assert.deepEqual(await readdir(f.backupRoot),[prior.id]);
    assert.deepEqual(await readdir(f.scratchRoot),[]);
    await symlink(join(f.configRoot,'other.secret'),join(f.dataRoot,'uploads','sample.webp'));
    await assert.rejects(createBackup(f));
    assert.deepEqual(await readdir(f.backupRoot),[prior.id]);
  } finally { await f.close(); }
});

test('manifest rejects unsafe paths, duplicated entries and invalid object indexes',()=>{
  const createdAt='2026-12-30T12:00:00.000Z',id='backup-20261230T120000000Z-aaaaaaaaaaaa';
  const db={type:'database',name:'admin.sqlite',object:'000000.enc',bytes:1,sha256:'a'.repeat(64)};
  assert.throws(()=>validateManifest({format:1,createdAt,id,files:[db,{...db,name:'../secret',object:'000001.enc',type:'upload'}]},id));
  assert.throws(()=>validateManifest({format:1,createdAt,id,files:[db,{...db,name:'x',object:'wrong',type:'upload'}]},id));
  assert.throws(()=>validateManifest({format:1,createdAt,id,files:[db,{...db,name:'x',object:'000001.enc',type:'upload'},{...db,name:'x',object:'000002.enc',type:'upload'}]},id));
});

test('retention selects newest seven dates and four distinct weeks, and stops on invalid bundle',async()=>{
  const range=Array.from({length:40},(_,i)=>({id:String(i),createdAt:new Date(Date.UTC(2026,11,30-i,3)).toISOString()}));
  const keep=retainedIds(range);
  for (let i=0;i<7;i++) assert(keep.has(String(i)));
  assert(keep.has('9') || keep.has('10') || keep.has('11') || keep.has('12'));
  assert(keep.size<=11 && keep.size>=7);
  const f=await fixture();
  try {
    const first=await createBackup({...f,now:new Date('2026-11-01T03:00:00Z')});
    const last=await createBackup(f);
    const bad=join(f.backupRoot,'backup-20261230T120000000Z-aaaaaaaaaaaa');
    await mkdir(bad);
    await assert.rejects(pruneBackups(f.backupRoot,key,last.id),/unauthenticated/);
    assert((await readdir(f.backupRoot)).includes(first.id));
  } finally { await f.close(); }
});

test('retention removes only authenticated expired bundles, preserves recent and unrelated directories',async()=>{
  const f=await fixture();
  try {
    const old=await createBackup({...f,now:new Date('2026-10-01T03:00:00Z')});
    const recent=[];
    for(const day of [8,15,22,24,25,26,27,28,29,30]) {
      recent.push(await createBackup({...f,now:new Date(Date.UTC(2026,11,day,3))}));
    }
    await mkdir(join(f.backupRoot,'unrelated'));
    await pruneBackups(f.backupRoot,key,recent.at(-1)!.id);
    const names=await readdir(f.backupRoot);
    assert(!names.includes(old.id));
    assert(names.includes('unrelated'));
    assert(names.includes(recent.at(-1)!.id));
    const expected=retainedIds([old,...recent]);
    for(const item of [old,...recent]) assert.equal(names.includes(item.id),expected.has(item.id));
  } finally { await f.close(); }
});

test('streamed, verified snapshot backs up without access to the live DB and rejects truncation', async()=>{
  const f=await fixture();
  try {
    const { createContentSnapshot } = await import('../src/content-snapshot.ts');
    const { Readable } = await import('node:stream');
    const snapshot=join(f.scratchRoot,'source.sqlite');
    await createContentSnapshot(join(f.dataRoot,'admin.sqlite'),snapshot);
    const bytes=await readFile(snapshot);
    const mediaOnly=join(f.root,'media-only');
    await mkdir(join(mediaOnly,'uploads'),{recursive:true});
    await writeFile(join(mediaOnly,'uploads','sample.webp'),'fake image');
    const manifest=await createBackup({...f,dataRoot:mediaOnly,snapshotInput:Readable.from([bytes])});
    assert.equal(manifest.files.length,7);
    await assert.rejects(createBackup({...f,dataRoot:mediaOnly,snapshotInput:Readable.from([bytes.subarray(0,bytes.length-1)])}));
    assert.deepEqual(await readdir(f.backupRoot),[manifest.id]);
    await assert.rejects(createBackup({...f,dataRoot:mediaOnly,snapshotInput:Readable.from([])}));
    assert.deepEqual(await readdir(f.backupRoot),[manifest.id]);
  } finally { await f.close(); }
});
