# 2-1 관리자 초기 실행 환경 검증 기록

- 기준일: 2026-12-30
- 상태: 구현, CI/GHCR, 실제 서버 배포·롤백·격리, 서버 접속 보안까지 완료

## 범위

React/Vite/TypeScript/Tailwind UI와 Hono/Node API, health endpoint, 별도 Docker Compose 프로젝트, GHCR 이미지 workflow, digest 기반 배포/롤백을 구현했다. 관리자 인증, 콘텐츠 접근, SQLite, AI, Tunnel 등 2-2 이후 기능은 구현하지 않았다.

## 운영 환경 점검

기존 환경 확인과 운영 영향 검토를 진행했다. 상세 운영 환경, 설치 사양, 네트워크 정보, 자격 증명 및 서버 경로는 공개 기록에 포함하지 않는다.

## 구현·검증

| 확인 | 결과 |
|---|---|
| npm ci | 성공 |
| npm run check (lint, typecheck, 콘텐츠 검증, 공개/관리자 빌드, Node 테스트) | 성공; 103개 테스트 통과 |
| API 직접 실행 | health 200, UI 200, JS/CSS 링크, no-store/noindex/CSP, 미구현 콘텐츠 API 404 확인 |
| 배포 스크립트 모의 시험 | 7개 통과: 배포·롤백, 동일 digest, pull 실패, 업데이트 실패 복원, 첫 실패, 잘못된 digest, 관리되지 않는 컨테이너/상태 불일치 거부 |
| Shell 문법 | 통과 |
| 실제 Docker 빌드와 격리 시험 | PR 및 main GitHub-hosted runner의 Docker 빌드·health·UI·네트워크 격리 시험 통과 |
| GHCR 게시 | main workflow 게시 성공, 로그에서 digest 확인 |
| 실제 서버 배포 | 성공. healthy, 외부 포트 없음, 읽기 전용, `no-new-privileges`, AppArmor `docker-default` 확인 |
| 실제 서버 롤백 | 서로 다른 이미지 2개로 배포한 뒤 이전 버전으로 되돌리고, 다시 최신 버전으로 복귀 |
| 서비스 간 격리 | 다른 서비스 네트워크에서 관리자 API 접속이 차단됨 |
| 서버 접속 | SSH는 키로만 로그인하고 비밀번호와 root 로그인은 막음. 외부에 SSH 포트를 열지 않고 Tailscale로 접속 확인 |
| 기존 AI 서비스 | 모델 목록과 GPU 사용이 이전과 같고, 포트는 서버 안쪽에만 열림 |

## GitHub 검증 기록

- [PR #20](https://github.com/jamie811/jamie811.github.io/pull/20): [CI](https://github.com/jamie811/jamie811.github.io/actions/runs/52714846949), [Admin image](https://github.com/jamie811/jamie811.github.io/actions/runs/52714847227) 모두 성공 후 병합.
- main: [CI](https://github.com/jamie811/jamie811.github.io/actions/runs/52715035132), [Admin image](https://github.com/jamie811/jamie811.github.io/actions/runs/52715035194), [Pages](https://github.com/jamie811/jamie811.github.io/actions/runs/52715035184) 성공.
- 검증·게시된 이미지: `ghcr.io/jamie811/techlog-admin@sha256:845725723dfe453e7cba7f4dfadf12e21e903e9cd0e78b197b14838025fc1a69`
- 실제 서버에는 전체 monorepo를 클론하지 않고 관리자 폴더에 배포 파일만 배치한다. UI/API는 이미지에 포함된다. 웹은 별도 형제 폴더로 구분할 수 있으며 실제 공개 사이트는 Pages에서 운영한다.

## 서버에서 겪은 오류

첫 배포에서 컨테이너가 `exec /sbin/docker-init: operation not permitted`로 시작하지 못했다. `init`을 꺼도 다음 실행 파일에서 같은 오류가 났다.

- 원인: snap으로 설치한 Docker와 `no-new-privileges`의 충돌. snap의 AppArmor 규칙 안에서 도는 Docker는 이 옵션이 켜지면 컨테이너를 `docker-default` 규칙으로 바꾸지 못한다([AppArmor 버그 1908448](https://bugs.launchpad.net/apparmor/+bug/1908448)). GitHub 실행 환경은 snap Docker가 아니라서 CI에서는 드러나지 않았다.
- 해결: Docker를 공식 apt 패키지로 바꿨다. 보안 옵션, 이미지, 배포 파일은 바꾸지 않았다.
- 확인: 공식 패키지에서 같은 이미지와 같은 설정이 그대로 정상 실행됐다.
- 함께 필요한 것: 공식 패키지에서 GPU를 쓰려면 NVIDIA Container Toolkit을 따로 설치해야 한다. 기존 볼륨은 새 저장 위치로 복사했다.

## 설계 결정

- `blog-admin` 전용 내부 네트워크와 볼륨, 외부 포트 없음; 비root, 읽기 전용 루트, 권한/자원 제한.
- GHCR 이미지의 검증과 게시를 분리하고 main에서만 게시한다. Docker context에는 공개 콘텐츠나 비밀값을 포함하지 않는다. 서버에서 검증된 digest를 직접 pull한다.
- 기존 Ollama를 변경하지 않고, 후속 단계에 생성 API 전용 프록시를 설계한다. 현재 관리자와 Ollama는 서로 연결하지 않는다.
- 실제 DB 스키마나 자격 증명은 만들지 않는다. 인증 전 외부 노출 금지.
- GitHub Pages 소유권 인증은 사용자가 이미 완료했다고 보고했다.

## 남은 확인

- 쓰지 않는 공유기 포트 규칙 정리
- 정전 후 자동 켜짐, 백업 저장 위치(2-3에서 백업과 함께 확인)
- 업데이트로 Docker가 바뀐 뒤에는 관리자와 AI 서비스 상태를 다시 확인

관리자 화면은 2-2에서 인증을 붙인 뒤에만 외부에서 접속할 수 있게 한다.
