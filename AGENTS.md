# AGENTS.md — 무언가를 알아버렸다

## 목표와 작업 범위
- 한국어 기술 블로그 및 커리어 포트폴리오. 상단 메뉴 Home / Blog / Projects / About / Search.
- Astro + React + TypeScript + Tailwind CSS, GitHub Pages, GitHub Actions. 관리자 직접 개발.
- 먼저 `docs/PLAN.md`, `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT_PLAN.md`, `docs/SETUP_CHECKLIST.md`를 읽을 것.
- 문서의 '제안'은 확정 기술로 취급하지 말 것. 추가 서비스, 비용, 권한, 외부 전송, 디자인 방향은 사용자 승인 후 확정한다.

## 개발 규칙
- `apps/web`, `apps/admin`, `apps/api`, `packages/shared`의 책임을 분리한다. npm workspaces는 개발계획의 제안이다.
- TypeScript strict, 접근성, 모바일 반응형, 키보드, 빌드/타입 검사/테스트를 기본으로 한다.
- 기존 사용자 변경을 보존한다. 관련 부분만 변경하고 작업 후 테스트 결과, 미완료 사항, 가정을 한국어로 보고한다.
- 코드 변경은 feature 브랜치와 PR 중심으로 관리하고, main 배포는 CI 통과 후 실시한다.
- 공개 URL은 `https://jamie811.github.io/` 예정. 정적 build에 서버 시크릿을 넣지 않는다.

## 콘텐츠 및 보안
- 공개 repo에는 게시 승인을 받은 파일만 저장한다. private 원본/초안/예약 글/미공개 이미지 및 개인·회사 내부 정보는 복제하지 않는다.
- 실제 측정하지 않은 수치, 경력, 글의 출처를 만들지 않는다. AI 결과는 승인 없이 발행하지 않는다.
- 인증, 최소 권한, 입력 검증, Git revision 충돌 방어를 구현한다. 에러/로그에 비밀키 또는 원문을 기록하지 않는다.
- 환경변수는 서버/CI 비밀 관리에서 사용하고 예시 파일에는 이름과 빈 값만 둔다. 제3자 비밀 및 자격증명을 커밋하지 않는다.
- 삭제/예약/공개 반영 시 원본 보존, 실패 복구 및 배포 성공 확인을 구분한다.

## Agent Skills
사용자가 지정한 스킬은 `docs/DEVELOPMENT_PLAN.md` 및 `.agents/skills/README.md` 참조. 아직 설치하지 않았다. 설치 전 공식 원본, SKILL.md, 실행 스크립트, 라이선스, 외부 접근, 권한을 검토하고 승인된 버전으로 고정한다. 개발 단계에 맞추어 필요한 스킬만 적용한다. 사용자 직접 디자인과 확정 디자인 시스템이 우선한다.
