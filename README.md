# 무언가를 알아버렸다

한국어 기술 블로그이자 커리어 포트폴리오. 실무의 문제 해결 과정, AI·AX, 데이터 분석, 개발 및 개인 프로젝트에서 알게 된 것을 기록합니다.

- 공개 주소: 개인 도메인 구입 예정 (테스트 배포: https://jamie811.github.io/)
- 공개 저장소: `jamie811/jamie811.github.io`
- 비공개 콘텐츠 저장소: `jamie811/tech-blog-content`

## 현재 상태

기획 문서와 초기 디렉터리 구조 등록 단계입니다. GitHub Pages의 배포 소스는 GitHub Actions로 설정했습니다. 앱, 의존성, CI/CD 워크플로, 관리자 API, 실제 사이트 배포는 아직 구현되지 않았습니다.

## 기획 문서

| 문서 | 내용 |
|---|---|
| [PLAN.md](docs/PLAN.md) | 프로젝트 기획 및 방향 |
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | 기능 명세 및 인수 기준 |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 시스템 및 데이터 설계 |
| [DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md) | 개발 단계, Agent Skills, 테스트 |
| [SETUP_CHECKLIST.md](docs/SETUP_CHECKLIST.md) | 초기 설정 현황과 Codex 시작 작업 |
| [AGENTS.md](AGENTS.md) | 개발 에이전트 작업 규칙 |

## 기술 스택

- 공개 사이트: Astro · React · TypeScript · Tailwind CSS · GitHub Pages · GitHub Actions
- 관리자(직접 개발): React · Vite · Node.js · Hono · SQLite · Docker Compose · Ollama

관리자는 집의 리눅스 서버에서 운영하며, 서버가 꺼져도 공개 사이트는 동작하도록 분리합니다. 기술별 확정·제안 구분은 [PLAN.md](docs/PLAN.md)를 참고하세요.

## 디렉터리

- `apps/web/`: 공개 Astro 사이트
- `apps/admin/`: 별도 React 관리자
- `apps/api/`: 관리자 서버 API
- `packages/shared/`: 공통 스키마/타입
- `packages/publisher/`: 콘텐츠 검증·공개본 생성 (예정)
- `deploy/`: 관리자 서버 배포 설정 (예정)
- `.github/workflows/`: CI/CD (구현 예정)
- `.agents/skills/`: 검토 및 승인된 프로젝트 스킬 (설치 예정)
- `docs/`: 기획/설계/개발 문서

공개 저장소에는 승인된 공개 콘텐츠만 포함합니다. 비공개 초안·토큰·내부 업무 자료는 넣지 않습니다.
