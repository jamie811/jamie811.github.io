# 2-1 관리자 초기 실행 환경 검증 기록

- 기준일: 2026-12-30
- 상태: 구현, 로컬 및 GitHub CI/GHCR 검증 완료. 운영 서버 배포·보안·실제 롤백 검증 대기

## 범위

React/Vite/TypeScript/Tailwind UI와 Hono/Node API, health endpoint, 별도 Docker Compose 프로젝트, GHCR 이미지 workflow, digest 기반 배포/롤백을 구현했다. 관리자 인증, 콘텐츠 접근, SQLite, AI, Tunnel 등 2-2 이후 기능은 구현하지 않았다.

## 운영 환경 점검

기존 환경 확인과 운영 영향 검토를 진행했다. 상세 운영 환경, 설치 사양, 네트워크 정보, 자격 증명 및 서버 경로는 공개 기록에 포함하지 않는다. 운영 환경에는 변경을 적용하지 않았으며, 실제 배포·보안 검증은 대기 상태다.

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
| 실제 서버 배포/상태/롤백 | 미실행; 서버에서 검증 필요 |

## GitHub 검증 기록

- [PR #20](https://github.com/jamie811/jamie811.github.io/pull/20): [CI](https://github.com/jamie811/jamie811.github.io/actions/runs/52714846949), [Admin image](https://github.com/jamie811/jamie811.github.io/actions/runs/52714847227) 모두 성공 후 병합.
- main: [CI](https://github.com/jamie811/jamie811.github.io/actions/runs/52715035132), [Admin image](https://github.com/jamie811/jamie811.github.io/actions/runs/52715035194), [Pages](https://github.com/jamie811/jamie811.github.io/actions/runs/52715035184) 성공.
- 검증·게시된 이미지: `ghcr.io/jamie811/techlog-admin@sha256:845725723dfe453e7cba7f4dfadf12e21e903e9cd0e78b197b14838025fc1a69`
- 실제 서버에는 전체 monorepo를 클론하지 않고 관리자 폴더에 배포 파일만 배치한다. UI/API는 이미지에 포함된다. 웹은 별도 형제 폴더로 구분할 수 있으며 실제 공개 사이트는 Pages에서 운영한다.

## 설계 결정

- `blog-admin` 전용 내부 네트워크와 볼륨, 외부 포트 없음; 비root, 읽기 전용 루트, 권한/자원 제한.
- GHCR 이미지의 검증과 게시를 분리하고 main에서만 게시한다. Docker context에는 공개 콘텐츠나 비밀값을 포함하지 않는다. 서버에서 검증된 digest를 직접 pull한다.
- 기존 Ollama를 변경하지 않고, 후속 단계에 생성 API 전용 프록시를 설계한다. 현재 관리자와 Ollama는 서로 연결하지 않는다.
- 실제 DB 스키마나 자격 증명은 만들지 않는다. 인증 전 외부 노출 금지.
- GitHub Pages 소유권 인증은 사용자가 이미 완료했다고 보고했다.

## 남은 확인

[배포 절차](../deploy/README.md)에 따라 실제 서버의 프로젝트 충돌/중지 컨테이너/볼륨/네트워크 상태를 확인한 후 배포한다. 첫 이미지 healthy 및 자원 격리를 점검하고, 두 번째 검증 이미지 이후 실제 롤백 시험을 수행한다. 서버 보안 확인과 운영 영향 변경은 별도 승인한다. 완료 확인 전 2-2로 넘어가지 않는다.
