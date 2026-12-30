import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readdir, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { backup } from 'node:sqlite';
import type { DatabaseSync } from 'node:sqlite';
import { CONTENT_DB_NAME, assertContentDatabase, readContentDatabase } from './content-db.ts';
import { decryptFile, decryptManifest, encryptFile, encryptManifest } from './backup-crypto.ts';
import type { FileDigest } from './backup-crypto.ts';

const maxDb = 64 * 1024 * 1024;
const maxUpload = 10 * 1024 * 1024;
const maxConfig = 1024 * 1024;
const configNames = ['compose.yml', 'compose.tunnel.yml', 'compose.backup.yml', 'deploy.sh', 'backup.sh'] as const;
const manifestName = 'manifest.enc';
const isBackupId = (s: string) => /^backup-\d{8}T\d{9}Z-[a-f0-9]{12}$/.test(s);
const datePrefix = (date: string) => 'backup-' + date.replace(/[-:.]/g, '') + '-';
const objectName = (i: number) => String(i).padStart(6, '0') + '.enc';
const safeName = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(s);
const validHash = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const plainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

type EntryType = 'database' | 'upload' | 'config';
interface Entry extends FileDigest { type: EntryType; name: string; object: string }
export interface Manifest { format: 1; id: string; createdAt: string; files: Entry[] }
interface BackupOptions {
  dataRoot: string; backupRoot: string; scratchRoot: string;
  configRoot?: string; key: Buffer; now?: Date;
}

async function expectDirectory(path: string) {
  if (!(await lstat(path)).isDirectory()) throw new Error('Expected existing directory');
}
async function expectFile(path: string, max: number) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > max) throw new Error('Missing or oversized backup input');
}
async function syncDirectory(path: string) {
  const fd = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { await fd.sync(); } finally { await fd.close(); }
}
async function mustNotExist(path: string) {
  try { await lstat(path); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Destination already exists');
}

function references(db: DatabaseSync) {
  return db.prepare('SELECT file_name, sha256 FROM uploads ORDER BY file_name').all().map(row => {
    if (!safeName(row.file_name) || !validHash(row.sha256)) throw new Error('Invalid upload reference');
    return { name: row.file_name, sha256: row.sha256 };
  });
}

export function validateManifest(raw: unknown, id: string): Manifest {
  if (!isBackupId(id) || !plainObject(raw) || raw.format !== 1 ||
      raw.id !== id || typeof raw.createdAt !== 'string' || !Number.isFinite(Date.parse(raw.createdAt)) ||
      new Date(raw.createdAt).toISOString() !== raw.createdAt || !id.startsWith(datePrefix(raw.createdAt)) ||
      !Array.isArray(raw.files) || raw.files.length < 1 || raw.files.length > 20_000) throw new Error('Invalid backup manifest');
  const seen = new Set<string>();
  const files: Entry[] = raw.files.map((value: unknown, i: number) => {
    if (!plainObject(value) || !safeName(value.name) || value.object !== objectName(i) ||
        !validHash(value.sha256) || typeof value.bytes !== 'number' ||
        !Number.isSafeInteger(value.bytes) || value.bytes < 0) throw new Error('Invalid backup entry');
    const type = value.type;
    if (type !== 'database' && type !== 'upload' && type !== 'config') throw new Error('Invalid backup entry type');
    if ((type === 'database' && (i !== 0 || value.name !== CONTENT_DB_NAME || value.bytes > maxDb)) ||
        (i === 0 && type !== 'database') ||
        (type === 'upload' && value.bytes > maxUpload) ||
        (type === 'config' && (!configNames.some(name => name === value.name) || value.bytes > maxConfig))) {
      throw new Error('Invalid backup entry scope');
    }
    const name = value.name, k = type + ':' + name;
    if (seen.has(k)) throw new Error('Duplicate backup entry');
    seen.add(k);
    return { type, name, bytes: value.bytes, sha256: value.sha256, object: objectName(i) };
  });
  return { format: 1, id, createdAt: raw.createdAt, files };
}

async function manifestAt(root: string, id: string, key: Buffer) {
  if (!isBackupId(id)) throw new Error('Invalid backup ID');
  const dir = join(root, id);
  await expectDirectory(dir);
  return validateManifest(await decryptManifest(join(dir, manifestName), key, id), id);
}

export async function createBackup(options: BackupOptions): Promise<Manifest> {
  const { dataRoot, backupRoot, scratchRoot, configRoot, key } = options;
  await Promise.all([expectDirectory(dataRoot), expectDirectory(backupRoot), expectDirectory(scratchRoot)]);
  if (resolve(dataRoot) === resolve(backupRoot)) throw new Error('Backup destination must not be the live data directory');
  const createdAt = (options.now ?? new Date()).toISOString();
  const id = datePrefix(createdAt) + randomBytes(6).toString('hex');
  const scratch = await mkdtemp(join(scratchRoot, 'sqlite-'));
  let staging: string | undefined;
  try {
    staging = await mkdtemp(join(backupRoot, '.pending-'));
    const dbPath = join(dataRoot, CONTENT_DB_NAME);
    await expectFile(dbPath, maxDb);
    const snapshot = join(scratch, CONTENT_DB_NAME);
    const db = readContentDatabase(dbPath);
    try {
      const pageSize = Number(db.prepare('PRAGMA page_size').get()?.page_size);
      if (Number(db.prepare('PRAGMA page_count').get()?.page_count) * pageSize > maxDb) throw new Error('Database backup size limit');
      await backup(db, snapshot, { rate: 128, progress: ({totalPages}) => {
        if (totalPages * pageSize > maxDb) throw new Error('Database backup size limit');
      } });
    } finally { db.close(); }
    const snap = readContentDatabase(snapshot);
    let refs: ReturnType<typeof references>;
    try { assertContentDatabase(snap, true); refs = references(snap); } finally { snap.close(); }
    const files: Entry[] = [];
    async function add(source: string, type: EntryType, name: string, max: number, expectedHash?: string) {
      if (files.length >= 20_000) throw new Error('Backup entry limit');
      await expectFile(source, max);
      const object = objectName(files.length);
      const digest = await encryptFile(source, join(staging!, object), key, id, object);
      if (digest.bytes > max || (expectedHash && digest.sha256 !== expectedHash)) throw new Error('Backup input hash or size mismatch');
      files.push({ type, name, object, ...digest });
    }
    await add(snapshot, 'database', CONTENT_DB_NAME, maxDb);
    // The immutable upload filenames and expected hashes are taken from the DB snapshot,
    // not from a second live DB query. New uploads may exist but are not included.
    await expectDirectory(join(dataRoot, 'uploads'));
    for (const ref of refs) {
      await add(join(dataRoot, 'uploads', ref.name), 'upload', ref.name, maxUpload, ref.sha256);
    }
    if (configRoot) {
      await expectDirectory(configRoot);
      for (const name of configNames) await add(join(configRoot, name), 'config', name, maxConfig);
    }
    const manifest = validateManifest({ format: 1, id, createdAt, files }, id);
    await encryptManifest(join(staging, manifestName), manifest, key, id);
    const authenticated = validateManifest(await decryptManifest(join(staging, manifestName), key, id), id);
    // Read back and authenticate every encrypted object before exposing the bundle.
    for (const file of authenticated.files) await decryptFile(join(staging, file.object), undefined, key, id, file.object, file);
    await syncDirectory(staging);
    const final = join(backupRoot, id);
    await mustNotExist(final);
    await rename(staging, final);
    staging = undefined;
    await syncDirectory(backupRoot);
    return manifest;
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true });
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function restoreBackup(backupRoot: string, restoreRoot: string, id: string, key: Buffer) {
  await Promise.all([expectDirectory(backupRoot), expectDirectory(restoreRoot)]);
  if (resolve(backupRoot) === resolve(restoreRoot)) throw new Error('Restore destination must be separate');
  const manifest = await manifestAt(backupRoot, id, key);
  const destination = join(restoreRoot, id);
  await mustNotExist(destination);
  let staging: string | undefined = await mkdtemp(join(restoreRoot, '.restore-'));
  try {
    await mkdir(join(staging, 'uploads'), {mode: 0o700});
    await mkdir(join(staging, 'config'), {mode: 0o700});
    for (const file of manifest.files) {
      const path = file.type === 'database' ? join(staging, CONTENT_DB_NAME) :
        join(staging, file.type === 'upload' ? 'uploads' : 'config', file.name);
      await decryptFile(join(backupRoot, id, file.object), path, key, id, file.object, file);
    }
    const db = readContentDatabase(join(staging, CONTENT_DB_NAME));
    try {
      assertContentDatabase(db, true);
      const actual = references(db);
      const expected = new Map(manifest.files.filter(f => f.type === 'upload').map(f => [f.name, f.sha256]));
      if (actual.length !== expected.size || actual.some(ref => expected.get(ref.name) !== ref.sha256)) {
        throw new Error('Database and image inventory mismatch');
      }
    } finally { db.close(); }
    await syncDirectory(join(staging, 'uploads'));
    await syncDirectory(join(staging, 'config'));
    await syncDirectory(staging);
    await mustNotExist(destination);
    await rename(staging, destination);
    staging = undefined;
    await syncDirectory(restoreRoot);
    return destination;
  } finally { if (staging) await rm(staging, { recursive: true, force: true }); }
}

// Seven latest distinct KST dates and four latest distinct KST Monday weeks.
export function retainedIds(manifests: Pick<Manifest, 'id' | 'createdAt'>[]) {
  const keep = new Set<string>(), days = new Set<string>(), weeks = new Set<string>();
  for (const item of [...manifests].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))) {
    const local = new Date(Date.parse(item.createdAt) + 9 * 3600_000);
    const day = local.toISOString().slice(0,10);
    local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
    const week = local.toISOString().slice(0,10);
    if (!days.has(day) && days.size < 7) { days.add(day); keep.add(item.id); }
    if (!weeks.has(week) && weeks.size < 4) { weeks.add(week); keep.add(item.id); }
  }
  return keep;
}

export async function pruneBackups(root: string, key: Buffer, newestId: string) {
  // Only authenticated, recognized bundle directories are candidates; invalid/unknown
  // files and incomplete staging directories are never removed.
  const manifests: Manifest[] = [];
  for (const entry of await readdir(root, {withFileTypes:true})) {
    if (entry.isDirectory() && isBackupId(entry.name)) {
      try { manifests.push(await manifestAt(root, entry.name, key)); }
      catch { throw new Error('Retention stopped: unauthenticated backup found'); }
    }
  }
  if (!manifests.some(m => m.id === newestId)) throw new Error('Retention stopped: new backup not verified');
  const keep = retainedIds(manifests);
  keep.add(newestId);
  for (const manifest of manifests) {
    if (!keep.has(manifest.id)) {
      const dir = join(root, manifest.id);
      await expectDirectory(dir);
      await rm(dir, { recursive: true, force: false });
    }
  }
  await syncDirectory(root);
}
