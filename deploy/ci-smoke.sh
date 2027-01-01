#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || { echo 'CI runner only' >&2; exit 1; }
[[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ ]] || exit 1
[[ $# -eq 1 && "$1" == blog-admin:ci ]] || exit 1
export ADMIN_IMAGE="$1"
project="blog-admin-ci-$GITHUB_RUN_ID"
dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
auth_file="$(mktemp "$dir/.ci-auth-XXXXXX")"
# Synthetic values only. Never use or copy an operator configuration into CI.
cat >"$auth_file" <<'JSON'
{"publicOrigin":"https://admin.example.test","accessIssuer":"https://example-team.cloudflareaccess.com","accessAudience":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","allowedEmail":"owner@example.test","githubClientId":"test-client-id","githubClientSecret":"test-client-secret","githubUserId":"12345"}
JSON
chmod 444 "$auth_file"
export ADMIN_AUTH_FILE="$auth_file"
export ADMIN_CONTENT_GIT_DIR="$(mktemp -d "$dir/.ci-content-git-XXXXXX")"
chmod 755 "$ADMIN_CONTENT_GIT_DIR"
export ADMIN_BACKUP_STATUS_DIR="$(mktemp -d "$dir/.ci-backup-status-XXXXXX")"
chmod 755 "$ADMIN_BACKUP_STATUS_DIR"
printf '{"lastSuccess":"2026-12-31T00:00:00Z","result":"ok","attemptAt":"2026-12-31T00:00:00Z"}\n' >"$ADMIN_BACKUP_STATUS_DIR/backup-status.json"
chmod 444 "$ADMIN_BACKUP_STATUS_DIR/backup-status.json"
compose() { docker compose --env-file /dev/null --project-name "$project" -f "$dir/compose.yml" "$@"; }
# Only the temporary, per-run CI project and synthetic configuration are removed.
backup_work=""
cleanup() {
  compose down -v --timeout 10 || true
  rm -f -- "$auth_file"
  rmdir -- "$ADMIN_CONTENT_GIT_DIR"
  rm -f -- "$ADMIN_BACKUP_STATUS_DIR/backup-status.json"
  rmdir -- "$ADMIN_BACKUP_STATUS_DIR"
  if [[ -n "$backup_work" ]]; then
    backup_compose down --timeout 10 || true
    sudo rm -rf -- "$backup_work"
  fi
}
trap cleanup EXIT
compose config --quiet
compose up -d --wait --wait-timeout 90 api
container="$(compose ps -q api)"
[[ -n "$container" ]]
test "$(docker inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$container")" = true
test "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$container")" = 0
test "$(docker inspect --format '{{.State.Health.Status}}' "$container")" = healthy
test "$(docker network inspect --format '{{.Internal}}' "${project}_private")" = true
test "$(docker network inspect --format '{{.Internal}}' "${project}_auth-egress")" = false
compose exec -T api node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
assert.notEqual(process.getuid(), 0);
assert.equal(existsSync('/app/apps/web/src/content'),false);
assert.equal(existsSync('/app/apps/api/src'),false);
assert.equal(existsSync('/app/secrets'),false);
const health=await fetch('http://127.0.0.1:3000/api/health');
assert.deepEqual(await health.json(),{status:'ok',service:'blog-admin',stage:'2-7'});
assert.equal((await fetch('http://127.0.0.1:3000/')).status,404);
const base='http://127.0.0.1:3001';
for (const path of ['/','/api/health','/api/session','/auth/login','/api/content/posts','/api/uploads/posts/ci-draft','/api/publication/jobs','/api/taxonomy','/api/dashboard']) {
  const response=await fetch(base+path,{headers:{'Cf-Access-Jwt-Assertion':'forged'},redirect:'manual'});
  assert.equal(response.status,401);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.match(response.headers.get('x-robots-tag')??'',/noindex/);
}
const {backupStatus}=await import('/app/apps/api/dist/dashboard.js');
assert.equal((await backupStatus()).result,'ok');
const html=readFileSync('/app/apps/admin/dist/index.html','utf8');
assert.match(html,/lang="ko"/);
const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(x=>x[1]);
assert(assets.some(x=>x.endsWith('.js')));
assert(assets.some(x=>x.endsWith('.css')));
for (const asset of assets) {
  assert.equal(existsSync('/app/apps/admin/dist'+asset),true);
  assert.equal((await fetch(base+asset)).status,401);
}
assert.equal(existsSync('/app/data/auth.sqlite'),true);
assert.equal(existsSync('/app/data/admin.sqlite'),true);
JS
# The connector-side network can reach the authenticated port but not loopback health.
docker run --rm --network "${project}_private" --entrypoint node blog-admin:ci --input-type=module -e '
  import assert from "node:assert/strict";
  assert.equal((await fetch("http://api:3001/api/session",{signal:AbortSignal.timeout(3000)})).status,401);
  await assert.rejects(fetch("http://api:3000/api/health",{signal:AbortSignal.timeout(3000)}));
'
# A different network cannot reach the administrative service on either interface.
for net in "${project}_private" "${project}_auth-egress"; do
  ip="$(docker network inspect --format '{{range .Containers}}{{.IPv4Address}}{{end}}' "$net")"
  ip="${ip%/*}"
  [[ -n "$ip" ]]
  docker run --rm --network bridge --entrypoint node blog-admin:ci -e 'fetch("http://"+process.argv[1]+":3001/api/session",{signal:AbortSignal.timeout(3000)}).then(()=>process.exit(1)).catch(()=>process.exit(0))' "$ip"
done
# Synthetic data only, on this run's isolated manager volume.
compose exec -T api node --input-type=module - <<'JS'
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { MediaService } from '/app/apps/api/dist/media.js';
const db=new DatabaseSync('/app/data/admin.sqlite');
db.exec('PRAGMA foreign_keys=ON');
db.prepare('INSERT INTO drafts VALUES (?,?,?,?,?,?,?)').run('posts','ci-draft','synthetic CI draft','{}',null,1,100);
const image=await sharp({create:{width:32,height:24,channels:3,background:'red'}}).png().toBuffer();
const item=await new MediaService(db,'/app/data/uploads').add('posts','ci-draft',image,'png');
db.prepare('UPDATE drafts SET body=?').run('synthetic CI draft\n![CI](./'+item.name+')');
db.prepare("INSERT INTO jobs(id,kind,targets_json,revision,status,stage,attempts,created_at,updated_at) VALUES (?,'publication',?,?,'queued','dispatching',1,100,100)").run('00000000-0000-4000-8000-000000000001',JSON.stringify([{type:'post',id:'ci-draft',action:'publish',sourceBlob:'b'.repeat(40),slug:'ci-draft'}]),'a'.repeat(40));
db.close();
JS
backup_compose() { docker compose --env-file /dev/null -p "$project-backup" -f "$dir/compose.backup.yml" "$@"; }
backup_work="$(mktemp -d "$dir/.ci-backup-XXXXXX")"
sudo install -d -m 700 -o 1000 -g 1000 "$backup_work/repository" "$backup_work/restore"
printf '%064d\n' 1 >"$backup_work/key"
sudo chown 1000:1000 "$backup_work/key"
sudo chmod 400 "$backup_work/key"
export BACKUP_DIR="$backup_work/repository" RESTORE_DIR="$backup_work/restore" BACKUP_KEY_FILE="$backup_work/key" BACKUP_DATA_VOLUME="${project}_data"
backup_compose config --quiet
backup_compose run --rm --no-deps --entrypoint node backup --input-type=module -e '
  import assert from "node:assert/strict";
  import {networkInterfaces} from "node:os";
  import {writeFileSync,existsSync} from "node:fs";
  assert(Object.values(networkInterfaces()).flat().every(a=>a.internal));
  assert.throws(()=>writeFileSync("/app/data/uploads/negative-test","denied"),/EROFS|EACCES/);
  assert(!existsSync("/var/run/docker.sock"));
  assert(!existsSync("/app/data/admin.sqlite"));
  assert(!existsSync("/app/data/auth.sqlite"));
'
result="$(compose exec -T api node /app/apps/api/dist/snapshot-cli.js | backup_compose run --rm --no-deps -T backup)"
printf '%s\n' "$result"
backup_id="$(printf '%s\n' "$result" | sed -n 's/^Verified backup: //p')"
[[ "$backup_id" =~ ^backup-[0-9]{8}T[0-9]{9}Z-[a-f0-9]{12}$ ]]
backup_compose run --rm --no-deps restore restore "$backup_id"
backup_compose run --rm --no-deps --entrypoint node restore --input-type=module -e '
  import assert from "node:assert/strict";
  import {DatabaseSync} from "node:sqlite";
  import {existsSync,readFileSync} from "node:fs";
  const root="/restore/"+process.argv[1];
  const db=new DatabaseSync(root+"/admin.sqlite",{readOnly:true});
  const row=db.prepare("SELECT file_name,sha256 FROM uploads").get();
  assert.equal(db.prepare("SELECT body FROM drafts").get().body,"synthetic CI draft\n![CI](./"+row.file_name+")");
  const job=db.prepare("SELECT revision,status,stage,attempts FROM jobs").get();
  assert.equal(job.revision,"a".repeat(40));
  assert.equal(job.stage,"dispatching");
  assert.equal(job.status,"queued");
  assert.equal(job.attempts,1);
  db.close();
  const bytes=readFileSync(root+"/uploads/"+row.file_name);
  const {createHash}=await import("node:crypto");
  assert.equal(createHash("sha256").update(bytes).digest("hex"),row.sha256);
  const sharp=(await import("sharp")).default;
  assert.equal((await sharp(bytes).metadata()).format,"webp");
  assert(!existsSync(root+"/auth.sqlite"));
  assert(!existsSync("/app/data/admin.sqlite"));
' "$backup_id"
compose exec -T api node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)})"
echo 'CI container health, authentication gate, network isolation, and encrypted backup/restore tests passed.' 
