import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { openContentDatabase, readContentDatabase, CONTENT_SCHEMA_VERSION, assertContentDatabase } from '../src/content-db.ts';

test('content database initializes independently, WAL, transactional version, persistent fixture', () => {
  const root = mkdtempSync(join(tmpdir(), 'content-db-'));
  try {
    const path = join(root, 'admin.sqlite');
    const db = openContentDatabase(path);
    assert.equal(db.prepare('PRAGMA journal_mode').get()?.journal_mode, 'wal');
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, CONTENT_SCHEMA_VERSION);
    assert.equal(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys, 1);
    db.prepare('INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?, ?)').run('posts','test','초안','{}',null,1,100);
    db.close();
    assert(existsSync(join(root,'uploads')));
    assert(!existsSync(join(root,'auth.sqlite')));
    const reopened = openContentDatabase(path);
    assert.equal(reopened.prepare('SELECT body FROM drafts').get()?.body,'초안');
    assertContentDatabase(reopened, true);
    reopened.close();
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('schema rejects invalid JSON, content types, versions, orphan uploads and invalid statuses', () => {
  const db = openContentDatabase(':memory:');
  try {
    const draft = db.prepare('INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?, ?)');
    assert.throws(()=>draft.run('unknown','x','body','{}',null,1,100));
    assert.throws(()=>draft.run('posts','x','body','[]',null,1,100));
    assert.throws(()=>draft.run('posts','x','body','{}',null,0,100));
    assert.throws(()=>db.prepare('INSERT INTO uploads VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('x','posts','missing','x.png','a'.repeat(64),1,1,null));
    assert.throws(()=>db.prepare('INSERT INTO jobs (id,kind,targets_json,status,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('x','publish','[]','invalid',1,1));
  } finally { db.close(); }
});

test('unknown, authentication-only or newer databases fail closed and are not migrated', () => {
  const root = mkdtempSync(join(tmpdir(),'content-version-'));
  try {
    const unknown = join(root,'auth.sqlite');
    const raw = new DatabaseSync(unknown);
    raw.exec('CREATE TABLE auth_session(token TEXT)');
    raw.close();
    assert.throws(()=>openContentDatabase(unknown), /Unsupported/);
    const original = new DatabaseSync(unknown,{readOnly:true});
    assert.equal(original.prepare('PRAGMA user_version').get()?.user_version,0);
    original.close();
    const newer=join(root,'admin.sqlite');
    const db=openContentDatabase(newer);
    db.exec('PRAGMA user_version=99');
    db.close();
    assert.throws(()=>openContentDatabase(newer), /Unsupported/);
    assert.throws(()=>readContentDatabase(newer), /Unsupported/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
