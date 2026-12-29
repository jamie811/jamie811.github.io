# 개발 규칙

이 저장소에서 작업할 때 따르는 기준이다. 기획은 [PLAN](docs/PLAN.md), 기능은 [REQUIREMENTS](docs/REQUIREMENTS.md), 설계는 [ARCHITECTURE](docs/ARCHITECTURE.md), 화면은 [DESIGN_SYSTEM](docs/DESIGN_SYSTEM.md)에 있다.

## 작업 방식

- 코드 변경은 `feature/*` 브랜치에서 PR로 올리고, CI를 통과하면 `main`에 합친다.
- 한 번에 한 단계씩 진행한다. 순서는 [DEVELOPMENT_PLAN](docs/DEVELOPMENT_PLAN.md)에 있다.
- TypeScript strict를 쓰고, 새 기능에는 테스트를 함께 추가한다.
- 화면은 모바일, 키보드 조작, 낮·밤 테마에서 모두 확인한다.
- 사이트 주소는 `apps/web/site.config.mjs` 한 곳에서 관리한다.
- 새 패키지나 외부 서비스를 들이기 전에 비용, 권한, 라이선스를 확인한다.

## 폴더별 역할

| 경로 | 역할 |
|---|---|
| `apps/web` | 공개 사이트 |
| `apps/admin`, `apps/api` | 관리자 화면과 API |
| `packages/shared` | 함께 쓰는 schema와 타입 |
| `packages/publisher` | 콘텐츠 검증과 발행 |
| `deploy` | 관리자 서버 배포 설정 |

## 콘텐츠

- `apps/web/src/content/`는 비공개 저장소의 발행 workflow로만 바꾼다. 샘플 콘텐츠는 예외다.
- 직접 확인한 수치와 출처만 적는다.
- 초안, 회사 내부 정보, 개인정보는 공개 저장소에 올리지 않는다.

## 보안

- 비밀값은 GitHub Secrets나 서버의 비밀 파일에만 둔다. 예시 파일에는 이름만 적는다.
- 서버 주소, 계정, 내부 IP를 문서와 코드에 적지 않는다.
- 발행의 검증·빌드 작업에는 공개 저장소 쓰기 토큰을 주지 않는다.
- 공개 저장소에 self-hosted runner를 연결하지 않고, `pull_request_target`을 쓰지 않는다.
- 관리자 API, SQLite, Ollama의 포트를 외부에 열지 않는다.
- 관리자 API는 Cloudflare Access 토큰과 앱 세션을 모두 검사한다.

발행과 되돌림 방지의 자세한 규칙은 ARCHITECTURE 9장을 따른다.
