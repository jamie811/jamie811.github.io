import { randomBytes } from 'node:crypto';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createBackup, pruneBackups, restoreBackup } from './backup.ts';
import { loadBackupKey, readStatus } from './backup-crypto.ts';

process.umask(0o077);
const root = process.env.BACKUP_ROOT ?? '/backup';
const statePath = join(root, 'backup-status.json');

async function status() {
  try {
    const state = await readStatus(statePath);
    if (state && typeof state === 'object' && 'lastSuccess' in state && 'result' in state && 'attemptAt' in state) {
      const validTime = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
      if ((state.lastSuccess === null || validTime(state.lastSuccess)) && (state.result === 'ok' || state.result === 'failed') && validTime(state.attemptAt)) {
        return { lastSuccess: state.lastSuccess, result: state.result, attemptAt: state.attemptAt };
      }
    }
  } catch { /* Initial installation or unreadable status. */ }
  return { lastSuccess: null };
}

async function writeStatus(result: 'ok' | 'failed', lastSuccess: string | null) {
  const tmp = join(root, '.status-' + randomBytes(8).toString('hex'));
  await writeFile(tmp, JSON.stringify({ result, lastSuccess, attemptAt: new Date().toISOString() }) + '\n', { flag:'wx', mode:0o600 });
  await rename(tmp, statePath);
}

async function main() {
  const [action, id, ...rest] = process.argv.slice(2);
  if (rest.length || !['backup','restore','status'].includes(action ?? '') || (action === 'restore' ? !id : id)) throw new Error('Invalid backup command');
  if (action === 'status') {
    const current = await status();
    console.log(JSON.stringify(current));
    return;
  }
  if (action === 'restore') {
    const key = await loadBackupKey(process.env.BACKUP_KEY_FILE ?? '/run/secrets/backup.key');
    try {
      await restoreBackup(root, process.env.RESTORE_ROOT ?? '/restore', id!, key);
      console.log('Restore verified into new directory.');
    } finally { key.fill(0); }
    return;
  }
  let lastSuccess = (await status()).lastSuccess;
  try {
    const key = await loadBackupKey(process.env.BACKUP_KEY_FILE ?? '/run/secrets/backup.key');
    try {
      const manifest = await createBackup({
        dataRoot: process.env.BACKUP_DATA_ROOT ?? '/app/data',
        backupRoot: root, scratchRoot: process.env.BACKUP_SCRATCH_ROOT ?? '/scratch',
        configRoot: process.env.BACKUP_CONFIG_ROOT ?? '/run/backup-config',
        key, snapshotInput: process.stdin,
      });
      lastSuccess = manifest.createdAt;
      await pruneBackups(root, key, manifest.id);
      await writeStatus('ok', lastSuccess);
      console.log(`Verified backup: ${manifest.id}`);
    } finally { key.fill(0); }
  } catch {
    try { await writeStatus('failed', lastSuccess); } catch { /* Failure remains visible through exit status and service journal. */ }
    throw new Error('Backup failed; inspect storage, key, DB and upload consistency locally.');
  }
}

main().catch(() => {
  // Never print exception messages containing live paths, SQL, file names or secrets.
  console.error('Backup operation failed. No live data was replaced.');
  process.exitCode = 1;
});
