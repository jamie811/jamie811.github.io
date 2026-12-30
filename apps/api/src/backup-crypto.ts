import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { appendFile, open, readFile, writeFile } from 'node:fs/promises';
import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const nonceSize = 12;
const tagSize = 16;
const maxManifestBytes = 4 * 1024 * 1024;
const context = (id: string, label: string) => Buffer.from(`techlog-backup-v1\0${id}\0${label}`);

export interface FileDigest { bytes: number; sha256: string }

export async function loadBackupKey(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 128) throw new Error('Invalid backup key file');
    const value = (await file.readFile('utf8')).trim();
    if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error('Invalid backup key file');
    return Buffer.from(value, 'hex');
  } finally { await file.close(); }
}

async function syncFile(path: string) {
  const file = await open(path, 'r+');
  try { await file.sync(); } finally { await file.close(); }
}

export async function encryptFile(source: string, destination: string, key: Buffer, id: string, label: string): Promise<FileDigest> {
  const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (!(await input.stat()).isFile()) throw new Error('Backup input is not a regular file');
    const nonce = randomBytes(nonceSize);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(context(id, label));
    const hash = createHash('sha256');
    let bytes = 0;
    const meter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length; hash.update(chunk); callback(null, chunk);
    } });
    await writeFile(destination, nonce, { flag: 'wx', mode: 0o600 });
    await pipeline(input.createReadStream({ autoClose: false }), meter, cipher, createWriteStream(destination, { flags: 'a' }));
    await appendFile(destination, cipher.getAuthTag());
    await syncFile(destination);
    return { bytes, sha256: hash.digest('hex') };
  } finally { await input.close(); }
}

export async function decryptFile(source: string, destination: string | undefined, key: Buffer, id: string, label: string, expected: FileDigest) {
  const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await input.stat();
    if (!stat.isFile() || stat.size !== expected.bytes + nonceSize + tagSize) throw new Error('Encrypted object length mismatch');
    const nonce = Buffer.alloc(nonceSize), tag = Buffer.alloc(tagSize);
    if ((await input.read(nonce, 0, nonceSize, 0)).bytesRead !== nonceSize ||
        (await input.read(tag, 0, tagSize, stat.size - tagSize)).bytesRead !== tagSize) throw new Error('Truncated encrypted object');
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(context(id, label));
    decipher.setAuthTag(tag);
    const hash = createHash('sha256');
    let bytes = 0;
    const meter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length; hash.update(chunk); callback(null, chunk);
    } });
    const stream = expected.bytes ?
      input.createReadStream({ start: nonceSize, end: stat.size - tagSize - 1, autoClose: false }) : Readable.from([]);
    const sink = destination ? createWriteStream(destination, { flags: 'wx', mode: 0o600 }) : new Writable({ write(_chunk, _encoding, callback) { callback(); } });
    await pipeline(stream, decipher, meter, sink);
    if (bytes !== expected.bytes || hash.digest('hex') !== expected.sha256) throw new Error('Restored object hash mismatch');
    if (destination) await syncFile(destination);
  } finally { await input.close(); }
}

export async function encryptManifest(path: string, payload: unknown, key: Buffer, id: string) {
  const bytes = Buffer.from(JSON.stringify(payload));
  if (bytes.length > maxManifestBytes) throw new Error('Backup manifest size limit');
  const nonce = randomBytes(nonceSize);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(context(id, 'manifest'));
  const encrypted = Buffer.concat([nonce, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  await writeFile(path, encrypted, { flag: 'wx', mode: 0o600 });
  await syncFile(path);
}

export async function decryptManifest(path: string, key: Buffer, id: string): Promise<unknown> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  let encrypted: Buffer;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < nonceSize + tagSize || stat.size > maxManifestBytes + nonceSize + tagSize) {
      throw new Error('Invalid encrypted manifest size');
    }
    encrypted = await file.readFile();
  } finally { await file.close(); }
  const decipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, nonceSize));
  decipher.setAAD(context(id, 'manifest'));
  decipher.setAuthTag(encrypted.subarray(-tagSize));
  return JSON.parse(Buffer.concat([decipher.update(encrypted.subarray(nonceSize, -tagSize)), decipher.final()]).toString('utf8'));
}

// Status metadata is intentionally non-sensitive. The encrypted manifest contains actual file names.
export async function readStatus(path: string): Promise<unknown> {
  const data = await readFile(path, 'utf8');
  if (data.length > 4096) throw new Error('Invalid status file');
  return JSON.parse(data);
}
