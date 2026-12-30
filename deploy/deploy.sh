#!/usr/bin/env bash
# 관리자 이미지를 배포하고, 실패하면 직전 버전으로 되돌린다.
#   ./deploy.sh sha256:<64자리>   지정한 이미지 배포
#   ./deploy.sh rollback          직전 버전으로 되돌리기
#   ./deploy.sh status            지금 버전 확인
set -euo pipefail
cd "$(dirname "$0")"

REPOSITORY="${IMAGE_REPOSITORY:-ghcr.io/jamie811/blog-admin}"
CURRENT=releases/current.env
PREVIOUS=releases/previous.env

fail() { echo "오류: $*" >&2; exit 1; }
image_of() { sed -n 's/^API_IMAGE=//p' "$1" 2>/dev/null || true; }
compose() { docker compose --env-file "$CURRENT" "$@"; }
start() { compose up --detach --wait --wait-timeout "${WAIT_SECONDS:-60}" --remove-orphans; }

mkdir -p releases
exec 9>releases/.lock
flock -n 9 || fail '다른 배포가 진행 중입니다'

case "${1:-}" in
  status)
    image="$(image_of "$CURRENT")"
    [ -n "$image" ] || fail '아직 배포한 적이 없습니다'
    echo "지금: $image"
    echo "직전: $(image_of "$PREVIOUS" | grep . || echo 없음)"
    compose ps
    exit
    ;;
  rollback)
    target="$(image_of "$PREVIOUS")"
    [ -n "$target" ] || fail '되돌릴 버전이 없습니다'
    ;;
  sha256:*)
    [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]] || fail 'digest 형식이 아닙니다. sha256: 뒤에 64자리를 붙이세요'
    target="$REPOSITORY@$1"
    ;;
  *) fail '사용법: ./deploy.sh sha256:<64자리> | rollback | status' ;;
esac

old="$(image_of "$CURRENT")"
[ "$target" != "$old" ] || { echo '이미 이 버전입니다'; start; exit; }

docker pull --quiet "$target" >/dev/null || fail '이미지를 받지 못했습니다. 바뀐 것은 없습니다'

# 데이터가 생긴 뒤에는 백업 없이 버전을 바꾸지 않는다(2-3에서 backup.sh를 만든다).
if [ -e data/admin.sqlite ]; then
  [ -x ./backup.sh ] || fail '데이터가 있는데 backup.sh가 없습니다'
  ./backup.sh || fail '백업에 실패했습니다. 바뀐 것은 없습니다'
fi

echo "API_IMAGE=$target" > "$CURRENT.new"
mv "$CURRENT.new" "$CURRENT"
if start; then
  if [ -n "$old" ]; then echo "API_IMAGE=$old" > "$PREVIOUS"; fi
  echo "배포했습니다: $target"
  exit
fi

echo '새 버전이 정상으로 시작하지 않았습니다. 최근 기록:' >&2
compose logs --tail 20 api >&2 || true
if [ -n "$old" ]; then
  echo "API_IMAGE=$old" > "$CURRENT"
  start || fail "직전 버전도 시작하지 못했습니다. 직접 확인하세요: $old"
  fail "직전 버전으로 되돌렸습니다: $old"
fi
compose down || true
rm -f "$CURRENT"
fail '되돌릴 버전이 없어 멈췄습니다'
