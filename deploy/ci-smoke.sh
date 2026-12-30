#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || { echo 'CI runner only' >&2; exit 1; }
[[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ ]] || exit 1
[[ $# -eq 1 && "$1" == blog-admin:ci ]] || exit 1
export ADMIN_IMAGE="$1"
project="blog-admin-ci-$GITHUB_RUN_ID"
dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
compose() { docker compose --env-file /dev/null --project-name "$project" -f "$dir/compose.yml" "$@"; }
# Only the temporary, per-run CI project is removed.
trap 'compose down -v --timeout 10' EXIT
compose config --quiet
compose up -d --wait --wait-timeout 90 api
container="$(compose ps -q api)"
[[ -n "$container" ]]
test "$(docker inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$container")" = true
test "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$container")" = 0
test "$(docker inspect --format '{{.State.Health.Status}}' "$container")" = healthy
test "$(docker network inspect --format '{{.Internal}}' "${project}_private")" = true
compose exec -T api node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
assert.notEqual(process.getuid(), 0);
// 권한 상한이 비어 있어 root가 되더라도 추가 권한을 얻지 못한다.
const status=readFileSync('/proc/self/status','utf8');
for(const set of ['CapPrm','CapEff','CapBnd']) assert.match(status,new RegExp(`^${set}:\\s+0+$`,'m'));
assert.equal(existsSync('/app/apps/web/src/content'),false);
assert.equal(existsSync('/app/apps/api/src'),false);
assert.equal(existsSync('/app/secrets'),false);
const base='http://127.0.0.1:3000';
const health=await fetch(base+'/api/health');
assert.deepEqual(await health.json(),{status:'ok',service:'blog-admin',stage:'2-1'});
const page=await fetch(base+'/');
assert.equal(page.status,200);
assert.equal(page.headers.get('cache-control'),'no-store');
assert.match(page.headers.get('x-robots-tag')??'',/noindex/);
const html=await page.text();
assert.match(html,/lang="ko"/);
const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(x=>x[1]);
assert(assets.some(x=>x.endsWith('.js')));
assert(assets.some(x=>x.endsWith('.css')));
for(const asset of assets) assert.equal((await fetch(base+asset)).status,200);
assert.equal((await fetch(base+'/api/content/posts')).status,404);
JS
# 권한을 올려 실행되는 프로그램이 이미지에 없다.
elevated="$(docker run --rm --network none --user 0 --entrypoint find blog-admin:ci / -xdev -type f -perm /6000)"
[[ -z "$elevated" ]] || { printf 'setuid/setgid files:\n%s\n' "$elevated" >&2; exit 1; }
# A different network cannot reach the private admin container.
ip="$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$container")"
[[ -n "$ip" ]]
docker run --rm --network bridge --entrypoint node blog-admin:ci -e 'fetch("http://"+process.argv[1]+":3000/api/health",{signal:AbortSignal.timeout(3000)}).then(()=>process.exit(1)).catch(()=>process.exit(0))' "$ip"
echo 'CI container smoke and isolation tests passed.'
