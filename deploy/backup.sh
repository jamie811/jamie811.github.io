#!/usr/bin/env bash
# Snapshot via the running API, then encrypt in a dedicated networkless worker.
set -euo pipefail
umask 077
DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
die() { printf '%s\n' "$*" >&2; exit 1; }
[[ $# -ge 1 && $# -le 2 ]] || die 'Usage: backup.sh {backup|status|restore BACKUP_ID}'
: "${BACKUP_DIR:?Set an existing backup directory}"
: "${BACKUP_KEY_FILE:?Set an existing key file}"
: "${RESTORE_DIR:?Set a separate existing recovery-test directory}"
[[ "$BACKUP_DIR" = /* && "$BACKUP_KEY_FILE" = /* && "$RESTORE_DIR" = /* ]] || die 'Use absolute paths'
[[ -d "$BACKUP_DIR" && ! -L "$BACKUP_DIR" && -d "$RESTORE_DIR" && ! -L "$RESTORE_DIR" ]] || die 'Existing non-symlink directories are required'
[[ -f "$BACKUP_KEY_FILE" && ! -L "$BACKUP_KEY_FILE" ]] || die 'Existing non-symlink key file required'
backup="$(realpath "$BACKUP_DIR")"
restore="$(realpath "$RESTORE_DIR")"
key="$(realpath "$BACKUP_KEY_FILE")"
[[ "$backup" != / && "$restore" != / && "$backup" != "$restore" && "$backup/" != "$restore/"* && "$restore/" != "$backup/"* ]] || die 'Backup and restore directories must be distinct and non-nested'
live="$(docker volume inspect --format '{{.Mountpoint}}' blog-admin_data)"
[[ -n "$live" && "$live" != / ]] || die 'Administrator data volume missing'
for destination in "$backup" "$restore"; do
  [[ "$destination/" != "$live/"* && "$live/" != "$destination/"* ]] || die 'Do not mount live data or its parent as backup or restore'
done
[[ "$key" != "$live/"* ]] || die 'Keep encryption key outside live data'
[[ "$(stat -c '%u' "$key")" = 1000 && "$(stat -c '%a' "$key")" =~ ^(400|600)$ ]] || die 'Key file must be owned by UID 1000, mode 400 or 600'
[[ "$key" != "$backup/"* && "$key" != "$restore/"* ]] || die 'Keep the key outside backup and recovery directories'
[[ -d "$DIR/.state" && -f "$DIR/.state/images" ]] || die 'Deploy the tested image first'
exec 9>"$DIR/.state/lock"
flock -n 9 || die 'Administrator deployment or backup is running'
exec 8>"$DIR/.state/backup.lock"
flock -n 8 || die 'Another backup or restore is running'
# Do not source the deployment state or accept a mutable image tag.
mapfile -t images <"$DIR/.state/images"
[[ "${#images[@]}" -eq 2 && "${images[0]}" =~ ^ghcr\.io/jamie811/techlog-admin@sha256:[0-9a-f]{64}$ ]] || die 'Invalid deployment image state'
export BACKUP_DATA_VOLUME=blog-admin_data ADMIN_IMAGE="${images[0]}" BACKUP_DIR="$backup" RESTORE_DIR="$restore" BACKUP_KEY_FILE="$key"
compose() { docker compose --env-file /dev/null -p blog-admin-backup -f "$DIR/compose.backup.yml" "$@"; }
case "$1" in
  backup)
    [[ $# -eq 1 ]] || die 'Unexpected argument'
    api_compose() { docker compose --env-file /dev/null -p blog-admin -f "$DIR/compose.yml" "$@"; }
    container="$(api_compose ps -q api)"
    [[ -n "$container" && "$(docker inspect --format '{{.Config.Image}} {{.State.Health.Status}}' "$container")" = "$ADMIN_IMAGE healthy" ]] || die 'Active API image is not running and healthy'
    api_compose exec -T api node /app/apps/api/dist/snapshot-cli.js | compose run --rm --no-deps -T backup
    ;;
  status) [[ $# -eq 1 ]] || die 'Unexpected argument'; compose run --rm --no-deps -T restore status ;;
  restore) [[ $# -eq 2 && "$2" =~ ^backup-[0-9]{8}T[0-9]{9}Z-[a-f0-9]{12}$ ]] || die 'Invalid backup ID'; compose run --rm --no-deps -T restore restore "$2" ;;
  *) die 'Unknown backup command' ;;
esac
