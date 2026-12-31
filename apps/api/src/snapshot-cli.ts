import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { CONTENT_DB_NAME } from './content-db.ts';
import { createContentSnapshot } from './content-snapshot.ts';

process.umask(0o077);
async function main() {
  const scratch = await mkdtemp(join(tmpdir(),'techlog-snapshot-'));
  try {
    const path = join(scratch, CONTENT_DB_NAME);
    await createContentSnapshot(process.env.ADMIN_CONTENT_DB ?? '/app/data/admin.sqlite', path);
    // stdout is exclusively the verified binary snapshot; diagnostics go to stderr.
    await pipeline(createReadStream(path), process.stdout);
  } finally { await rm(scratch,{recursive:true,force:true}); }
}
main().catch(() => {
  console.error('Content database snapshot failed.');
  process.exitCode = 1;
});
