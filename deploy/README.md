# 관리자 배포 (2-1)

관리자 초기 UI와 Hono API 전용이다. 다른 서비스, Ollama, 공유 네트워크, GitHub Pages와 분리한다. 로그인, SQLite, Tunnel, AI, 예약 발행은 아직 적용하지 않는다. 외부 접속을 열지 않는다.

## 사전 점검

소스 저장소는 개발용 monorepo로 유지하고 서버에는 검증된 이미지와 배포 파일만 둔다. 서버의 프로젝트 루트 아래 `admin/`과 `web/`은 별도 형제 디렉터리로 관리한다. 공개 웹은 GitHub Pages에서 운영하므로 서버에 웹 컨테이너를 설치할 필요는 없다.

관리자 서버에 전체 저장소를 클론하지 않는다. 확인한 main commit의 `deploy/compose.yml`, `deploy/deploy.sh`, `deploy/preflight.sh`을 관리자 디렉터리에만 내려받고 해시를 비교한다. 해당 폴더에서 아래 명령을 실행한다. 기존 디렉터리를 덮어쓰거나 다른 프로젝트를 이동하지 않는다.

```sh
sudo bash preflight.sh
sudo docker ps -a
sudo docker network ls
sudo docker volume ls
```

Docker 소켓 권한이 없으면 sudo를 사용한다. 편의를 위해 소켓 권한을 풀거나 docker 그룹을 추가하지 않는다. 기존 컨테이너가 중지되어 있어도 자동으로 시작하지 않는다. `blog-admin` 프로젝트 이름/볼륨/네트워크가 다른 용도로 이미 쓰이는지 확인한다. 실제 SSH 설정(`sudo sshd -T`), 방화벽, 공유기 및 자동 보안 업데이트 상태도 로컬에서 검토한다. 접속 경로 변경 및 SSH 설정 변경은 대체 접속 수단을 확인하고 별도 승인받는다. 주소, 계정, 자격 증명, 상세 내부 네트워크 정보는 공개 문서에 기록하지 않는다.

## 첫 배포

1. main의 Admin image workflow가 성공했는지 확인한다. 실행 요약의 `ghcr.io/jamie811/techlog-admin@sha256:...` 전체 값을 사용한다. mutable 태그로 배포하지 않는다.
2. 패키지가 비공개라면 읽기 권한이 있는 계정에서 최소 범위(`read:packages`)의 PAT를 발급하고 서버 터미널에서 `sudo docker login ghcr.io`로 인증한다. 토큰은 프롬프트에만 입력한다. Git, 채팅, 명령 인수에 넣지 않는다. 공개 전환은 자동으로 하지 않는다.
3. 관리자 전용 디렉터리에서 실행한다(아래 DIGEST를 실제 값으로 대체).

```sh
sudo bash deploy.sh deploy 'ghcr.io/jamie811/techlog-admin@sha256:DIGEST'
sudo bash deploy.sh status
sudo docker compose --project-name blog-admin ls
```

상태의 active digest와 컨테이너 healthy 여부를 확인한다. 호스트 포트 미게시, 전용 네트워크·볼륨, non-root와 읽기 전용 루트를 확인한다. sudo 접근이 필요한 경우 일관되게 sudo를 사용한다. registry 로그인 정보를 계속 보관할 필요가 없다면 `sudo docker logout ghcr.io`로 지운다(다음 pull 전 다시 로그인).

UI는 외부 접속을 열지 않고 컨테이너 내부에서 확인한다. 다음 명령의 DIGEST를 현재 active 값으로 바꾼다.

```sh
sudo env ADMIN_IMAGE='ghcr.io/jamie811/techlog-admin@sha256:DIGEST' docker compose --env-file /dev/null -p blog-admin -f compose.yml exec -T api node -e 'fetch("http://127.0.0.1:3000/api/health").then(r=>r.json()).then(console.log)'
```

## 업데이트·롤백

같은 deploy 명령에 새 검증된 digest를 전달한다. pull 실패 시 기존 컨테이너를 건드리지 않는다. health 실패 시 직전 active 이미지로 복구하며 성공 기록을 변경하지 않는다. 첫 배포 실패 시 해당 API 컨테이너만 제거하고 볼륨은 유지한다.

```sh
sudo bash deploy.sh rollback
sudo bash deploy.sh status
```

성공 배포 두 건이 있어야 이전 digest가 기록된다. 첫 배포만 실행한 상태라면 실제 버전 간 롤백 시험은 아직 불가능하다. 상태 파일은 관리자 디렉터리의 `.state/`에 보존하며 Git에 넣지 않는다. 수동으로 컨테이너를 교체했거나 상태와 실제 이미지가 다르면 스크립트가 중단한다. 원인을 파악하기 전 강제로 상태 파일을 수정하거나 다른 프로젝트를 삭제하지 않는다. SQLite 도입 후에는 별도의 DB 백업·마이그레이션·복원 검증이 필요하다.

## Ollama

현재 공유 Ollama와 연결하지 않는다. 후속 단계에서는 관리자 전용 내부 네트워크에서 생성 API만 허용하는 프록시를 통해 호출한다. 기존 서비스의 모델·GPU·네트워크 변경은 별도 승인한다.
