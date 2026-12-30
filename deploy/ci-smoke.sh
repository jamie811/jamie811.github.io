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
compose() { docker compose --env-file /dev/null --project-name "$project" -f "$dir/compose.yml" "$@"; }
# Only the temporary, per-run CI project and synthetic configuration are removed.
trap 'compose down -v --timeout 10 || true; rm -f -- "$auth_file"' EXIT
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
assert.deepEqual(await health.json(),{status:'ok',service:'blog-admin',stage:'2-2'});
assert.equal((await fetch('http://127.0.0.1:3000/')).status,404);
const base='http://127.0.0.1:3001';
for (const path of ['/','/api/health','/api/session','/auth/login','/api/content/posts']) {
  const response=await fetch(base+path,{headers:{'Cf-Access-Jwt-Assertion':'forged'},redirect:'manual'});
  assert.equal(response.status,401);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.match(response.headers.get('x-robots-tag')??'',/noindex/);
}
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
echo 'CI container health, authentication gate and network isolation tests passed.'
