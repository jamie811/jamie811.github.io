import { createWriteStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { backup } from 'node:sqlite';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assertContentDatabase, readContentDatabase } from './content-db.ts';

export const MAX_DB_BYTES = 64 * 1024 * 1024;

export async function validateSnapshot(path: string) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > MAX_DB_BYTES) throw new Error('Invalid database snapshot size');
  const db = readContentDatabase(path);
  try {
    assertContentDatabase(db, true);
    const bytes = Number(db.prepare('PRAGMA page_count').get()?.page_count) *
      Number(db.prepare('PRAGMA page_size').get()?.page_size);
    if (info.size !== bytes) throw new Error('Incomplete database snapshot');
  } finally { db.close(); }
}

// Run in the API container: the SQLite WAL/SHM files need a writable filesystem
// for locking, even with a read-only database connection.
export async function createContentSnapshot(source: string, destination: string) {
  const info = await lstat(source);
  if (!info.isFile() || info.size > MAX_DB_BYTES) throw new Error('Invalid database source');
  const db = readContentDatabase(source);
  try {
    const pageSize = Number(db.prepare('PRAGMA page_size').get()?.page_size);
    if (Number(db.prepare('PRAGMA page_count').get()?.page_count) * pageSize > MAX_DB_BYTES) throw new Error('Database backup size limit');
    await backup(db, destination, { rate: 128, progress: ({totalPages}) => {
      if (totalPages * pageSize > MAX_DB_BYTES) throw new Error('Database backup size limit');
    } });
  } finally { db.close(); }
  await validateSnapshot(destination);
}

export async function receiveSnapshot(input: Readable, destination: string) {
  let bytes = 0;
  const limit = new Transform({transform(chunk: Buffer, _encoding, callback) {
    bytes += chunk.length;
    if (bytes > MAX_DB_BYTES) callback(new Error('Database backup size limit'));
    else callback(null, chunk);
  }});
  await pipeline(input, limit, createWriteStream(destination,{flags:'wx',mode:0o600}));
  await validateSnapshot(destination);
}
