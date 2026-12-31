import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';

export const CONTENT_DB_NAME = 'admin.sqlite';
export const CONTENT_SCHEMA_VERSION = 1;
const APPLICATION_ID = 0x544c4f47; // TLOG; deliberately different from the authentication database

const migration1 = `
  CREATE TABLE drafts (
    content_type TEXT NOT NULL CHECK(content_type IN ('posts','projects','pages','settings')),
    content_id TEXT NOT NULL CHECK(length(content_id) BETWEEN 1 AND 128),
    body TEXT NOT NULL,
    frontmatter_json TEXT NOT NULL CHECK(json_valid(frontmatter_json) AND json_type(frontmatter_json) = 'object'),
    base_revision TEXT,
    version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
    updated_at INTEGER NOT NULL CHECK(updated_at >= 0),
    PRIMARY KEY(content_type, content_id)
  ) STRICT;
  CREATE TABLE uploads (
    id TEXT PRIMARY KEY NOT NULL,
    content_type TEXT NOT NULL,
    content_id TEXT NOT NULL,
    file_name TEXT NOT NULL UNIQUE CHECK(length(file_name) BETWEEN 1 AND 128 AND file_name NOT IN ('.','..') AND instr(file_name,'/') = 0 AND instr(file_name,char(92)) = 0),
    sha256 TEXT NOT NULL CHECK(length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
    width INTEGER NOT NULL CHECK(width > 0),
    height INTEGER NOT NULL CHECK(height > 0),
    committed_at INTEGER,
    FOREIGN KEY(content_type, content_id) REFERENCES drafts(content_type, content_id) ON DELETE RESTRICT
  ) STRICT;
  CREATE TABLE jobs (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL,
    targets_json TEXT NOT NULL CHECK(json_valid(targets_json) AND json_type(targets_json) = 'array'),
    revision TEXT,
    status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed','cancelled')),
    stage TEXT,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
    run_id TEXT,
    public_commit TEXT,
    error_code TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE audit_events (
    id INTEGER PRIMARY KEY,
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT,
    revision TEXT,
    result TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX drafts_updated ON drafts(updated_at);
  CREATE INDEX uploads_content ON uploads(content_type, content_id);
  CREATE INDEX jobs_status ON jobs(status, updated_at);
  CREATE INDEX audit_created ON audit_events(created_at);
`;

export function assertContentDatabase(db: DatabaseSync, integrity = false) {
  if (db.prepare('PRAGMA application_id').get()?.application_id !== APPLICATION_ID ||
      db.prepare('PRAGMA user_version').get()?.user_version !== CONTENT_SCHEMA_VERSION) {
    throw new Error('Unsupported content database schema');
  }
  // Check the required tables. No implicit downgrade or reconstruction.
  for (const name of ['drafts', 'uploads', 'jobs', 'audit_events']) {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name)) {
      throw new Error('Invalid content database schema');
    }
  }
  if (integrity && (db.prepare('PRAGMA integrity_check').all().some(row => row.integrity_check !== 'ok') ||
      db.prepare('PRAGMA foreign_key_check').all().length)) {
    throw new Error('Content database integrity check failed');
  }
}

export function openContentDatabase(path: string) {
  const parent = dirname(path);
  if (path !== ':memory:') mkdirSync(parent, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      const version = db.prepare('PRAGMA user_version').get()?.user_version;
      const applicationId = db.prepare('PRAGMA application_id').get()?.application_id;
      if (version === 0 && applicationId === 0 &&
          !db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
        db.exec(migration1);
        db.exec(`PRAGMA application_id=${APPLICATION_ID}; PRAGMA user_version=${CONTENT_SCHEMA_VERSION};`);
      }
      assertContentDatabase(db);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    }
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    if (path !== ':memory:') mkdirSync(join(parent, 'uploads'), { recursive: true, mode: 0o700 });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function readContentDatabase(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;');
    assertContentDatabase(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
