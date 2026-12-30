#!/usr/bin/env bash
# Target this Compose project only; no remote login, credential generation or system edits.
set -euo pipefail
umask 077
DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
STATE="$DIR/.state"
FILE="$STATE/images"
AUTH_FILE="${ADMIN_AUTH_FILE:-$DIR/secrets/admin-auth.json}"
[[ "$AUTH_FILE" = /* ]] || AUTH_FILE="$DIR/$AUTH_FILE"
REPOSITORY="ghcr.io/jamie811/techlog-admin"
die() { printf '%s\n' "$*" >&2; exit 1; }
valid() { [[ "$1" =~ ^ghcr\.io/jamie811/techlog-admin@sha256:[0-9a-f]{64}$ ]]; }
compose() { ADMIN_IMAGE="$1" ADMIN_AUTH_FILE="$AUTH_FILE" docker compose --env-file /dev/null --project-name blog-admin -f "$DIR/compose.yml" "${@:2}"; }
# Never source state as shell code.
read_state() {
  active=""; previous=""
  if [[ -f "$FILE" ]]; then
    mapfile -t stored <"$FILE"
    [[ ${#stored[@]} -eq 2 ]] || die "Invalid deployment state"
    active="${stored[0]}"; previous="${stored[1]}"
    valid "$active" || die "Invalid active digest"
    [[ -z "$previous" ]] || valid "$previous" || die "Invalid previous digest"
  fi
}
save_state() {
  local tmp
  tmp="$(mktemp "$STATE/images.XXXXXX")"
  printf '%s\n%s\n' "$1" "$2" >"$tmp"
  mv -f -- "$tmp" "$FILE"
}
assert_managed() {
  local container actual
  container="$(compose "$1" ps -a -q api)"
  if [[ -z "$container" ]]; then
    [[ -z "$active" ]] || die "Recorded container missing; inspect before retrying"
  else
    [[ -n "$active" ]] || die "Unmanaged container exists; refusing to replace it"
    actual="$(docker inspect --format '{{.Config.Image}}' "$container")"
    [[ "$actual" == "$active" ]] || die "Running image differs from state; inspect before retrying"
  fi
}
rollout() {
  local candidate="$1"
  valid "$candidate" || die "Use $REPOSITORY@sha256:<64 lowercase hex characters>"
  [[ -f "$AUTH_FILE" && -s "$AUTH_FILE" && ! -L "$AUTH_FILE" ]] || die "Missing authentication configuration; existing service unchanged"
  assert_managed "$candidate"
  # Pulling a failing image must leave the existing service unchanged.
  docker pull "$candidate" || die "Image pull failed; existing service unchanged"
  if compose "$candidate" up -d --wait --wait-timeout 90 api; then
    if [[ "$candidate" != "$active" ]]; then save_state "$candidate" "$active"; fi
    printf 'Healthy: %s\n' "$candidate"
    return
  fi
  if [[ -n "$active" ]]; then
    printf 'New image failed; restoring previous active image.\n' >&2
    compose "$active" up -d --wait --wait-timeout 90 api || die "Restore failed; inspect the blog-admin service"
  else
    # Only remove the failed first-attempt container belonging to this project; keep volumes.
    compose "$candidate" rm -sf api || die "First deployment failed; inspect the blog-admin service"
  fi
  die "Deployment failed; successful deployment state was not changed"
}
command -v docker >/dev/null || die "Docker is required"
command -v flock >/dev/null || die "flock is required"
mkdir -p "$STATE"
exec 9>"$STATE/lock"
flock -n 9 || die "Another blog-admin deployment is running"
read_state
case "${1:-}" in
  deploy) [[ $# -eq 2 ]] || die "Usage: deploy.sh deploy IMAGE@sha256:DIGEST"; rollout "$2" ;;
  rollback) [[ $# -eq 1 && -n "$previous" ]] || die "No previous deployed digest"; rollout "$previous" ;;
  status) [[ $# -eq 1 ]] || die "Usage: deploy.sh status"; [[ -n "$active" ]] || { echo "No successful deployment yet."; exit 0; }; printf 'Active: %s\nPrevious: %s\n' "$active" "${previous:-none}"; compose "$active" ps api ;;
  *) die "Usage: deploy.sh {deploy IMAGE@sha256:DIGEST|rollback|status}" ;;
esac
