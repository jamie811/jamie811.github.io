# AGENTS.md — 해 뜰 때까지

## 목표와 작업 범위
- 한국어 기술 블로그 및 커리어 포트폴리오. 상단 메뉴 Home / Blog / Projects / About / Search.
- 공개 사이트: Astro + React + TypeScript + Tailwind CSS, GitHub Pages, GitHub Actions.
- 관리자: 직접 개발하며 집의 리눅스 서버에서 운영한다. 공개 사이트는 집 서버에 의존하지 않아야 한다.
- 먼저 `docs/PLAN.md`, `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT_PLAN.md`, `docs/SETUP_CHECKLIST.md`를 읽을 것. 화면을 고칠 때는 `docs/DESIGN_SYSTEM.md`를 따른다.
- 문서의 '제안'은 확정 기술로 취급하지 말 것. 추가 서비스, 비용, 권한, 외부 전송, 디자인 방향은 사용자 승인 후 확정한다.

## 개발 규칙
- `apps/web`, `apps/admin`, `apps/api`, `packages/shared`, `packages/publisher`, `deploy/`의 책임을 분리한다. npm workspaces는 개발계획의 제안이다.
- `docs/DEVELOPMENT_PLAN.md`의 단계 순서를 따른다. 이후 단계의 기능을 미리 구현하지 않는다.
- TypeScript strict, 접근성, 모바일 반응형, 키보드, 빌드/타입 검사/테스트를 기본으로 한다.
- 기존 사용자 변경을 보존한다. 관련 부분만 변경하고 작업 후 테스트 결과, 미완료 사항, 가정을 한국어로 보고한다.
- 코드 변경은 feature 브랜치와 PR 중심으로 관리하고, main 배포는 CI 통과 후 실시한다.
- 공개 URL은 구입할 개인 도메인이다. 결정 전 테스트 배포는 `https://jamie811.github.io/`에서 `noindex`로 한다. `noindex`는 보호 수단이 아니므로 공개 가능한 내용만 배포한다. 사이트 주소를 코드에 직접 쓰지 않고 설정에서 읽는다. 정적 build에 서버 시크릿을 넣지 않는다.

## 콘텐츠 및 보안
- 공개 repo에는 게시 승인을 받은 파일만 저장한다. private 원본/초안/예약 글/미공개 이미지 및 개인·회사 내부 정보는 복제하지 않는다.
- 실제 측정하지 않은 수치, 경력, 글의 출처를 만들지 않는다. AI 결과는 승인 없이 발행하지 않는다.
- 인증, 최소 권한, 입력 검증, Git revision 충돌 방어를 구현한다. 에러/로그에 비밀키 또는 원문을 기록하지 않는다.
- 환경변수는 서버/CI 비밀 관리에서 사용하고 예시 파일에는 이름과 빈 값만 둔다. 제3자 비밀 및 자격증명을 커밋하지 않는다.
- 삭제/예약/공개 반영 시 원본 보존, 실패 복구 및 배포 성공 확인을 구분한다.

## 발행과 서버
- 공개 콘텐츠(`apps/web/src/content/`)를 손으로 수정하지 않는다. 비공개 저장소의 발행 workflow로만 반영한다. 1단계 초기의 샘플 콘텐츠는 예외다.
- 발행의 검증·빌드 작업에는 공개 저장소 쓰기 토큰을 주지 않는다. 반영 작업은 외부 패키지 설치나 빌드 없이 허용 경로와 diff를 검사한 뒤 커밋한다.
- 비공개 저장소의 콘텐츠를 코드로 실행하지 않는다.
- 현재 공개본보다 오래된 revision을 발행하지 않는다. 복원은 새 커밋으로만 한다.
- 공개 저장소 커밋만으로 발행 완료로 처리하지 않는다. `release.json`과 대상 페이지를 확인한다.
- 공개 저장소에 self-hosted runner를 연결하지 않는다. `pull_request_target`을 사용하지 않는다.
- 자동저장은 SQLite, 명시적 저장은 비공개 Git에 한다. Git 커밋이 확인되기 전에 저장 완료로 표시하지 않는다.
- 관리자 API, SQLite, Ollama의 포트를 호스트 외부에 열지 않는다. 같은 서버의 다른 서비스와 Docker 네트워크를 공유하지 않는다.
- Cloudflare Tunnel만으로 인증됐다고 보지 않는다. Access 토큰과 앱 세션을 모두 검사한다.
- 서버 주소, 계정, 내부 IP 같은 접속 정보를 문서와 코드에 적지 않는다.

## Agent Skills
사용자가 지정한 스킬은 `docs/DEVELOPMENT_PLAN.md` 및 `.agents/skills/README.md` 참조. 아직 설치하지 않았다. 설치 전 공식 원본, SKILL.md, 실행 스크립트, 라이선스, 외부 접근, 권한을 검토하고 승인된 버전으로 고정한다. 개발 단계에 맞추어 필요한 스킬만 적용한다. 사용자 직접 디자인과 확정 디자인 시스템이 우선한다.
