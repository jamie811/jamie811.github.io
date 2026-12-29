# 해 뜰 때까지

한국어 기술 블로그이자 커리어 포트폴리오. 실무의 문제 해결 과정, AI·AX, 데이터 분석, 개발 및 개인 프로젝트에서 알게 된 것을 기록합니다.

- 공개 주소: 개인 도메인 구입 예정 (테스트 배포: https://jamie811.github.io/)
- 공개 저장소: `jamie811/jamie811.github.io`
- 비공개 콘텐츠 저장소: `jamie811/tech-blog-content`

## 현재 상태

1-1에서 공개 Astro 앱과 CI/Pages 배포를, 1-2에서 저장소 간 발행 권한을, 1-3에서 콘텐츠 schema와 검증기를, 1-4에서 디자인과 다섯 메뉴를, 1-5에서 한국어 검색을, 1-6에서 검색 노출 설정과 404를, 1-7에서 콘텐츠 발행을 만들었습니다. 현재 콘텐츠는 모두 가짜 샘플입니다. 테스트 페이지는 검색 제외(`noindex`) 상태입니다. 원격 실행·배포 결과는 [1-1 검증 기록](docs/STAGE_1_1_REPORT.md)을 참조하세요. 관리자는 아직 구현되지 않았습니다.

## 기획 문서

| 문서 | 내용 |
|---|---|
| [PLAN.md](docs/PLAN.md) | 프로젝트 기획 및 방향 |
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | 기능 명세 및 인수 기준 |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 시스템 및 데이터 설계 |
| [DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md) | 개발 단계, Agent Skills, 테스트 |
| [SETUP_CHECKLIST.md](docs/SETUP_CHECKLIST.md) | 초기 설정 현황과 Codex 시작 작업 |
| [AGENTS.md](AGENTS.md) | 개발 에이전트 작업 규칙 |
| [STAGE_1_1_REPORT.md](docs/STAGE_1_1_REPORT.md) | 초기 환경 검증 기록 |
| [STAGE_1_2_REPORT.md](docs/STAGE_1_2_REPORT.md) | 발행 권한 검증 기록 |
| [STAGE_1_3_REPORT.md](docs/STAGE_1_3_REPORT.md) | 콘텐츠 schema 검증 기록 |
| [DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | 색, 글자, 배치 기준 |
| [STAGE_1_4_REPORT.md](docs/STAGE_1_4_REPORT.md) | 디자인과 화면 검증 기록 |
| [STAGE_1_5_REPORT.md](docs/STAGE_1_5_REPORT.md) | 한국어 검색 비교와 검증 기록 |
| [STAGE_1_6_REPORT.md](docs/STAGE_1_6_REPORT.md) | 검색 노출, 크롤러 정책, 404 검증 기록 |
| [STAGE_1_7_REPORT.md](docs/STAGE_1_7_REPORT.md) | 발행 검증 기록 |

## 기술 스택

- 공개 사이트: Astro · React · TypeScript · Tailwind CSS · GitHub Pages · GitHub Actions
- 관리자(직접 개발): React · Vite · Node.js · Hono · SQLite · Docker Compose · Ollama

관리자는 집의 리눅스 서버에서 운영하며, 서버가 꺼져도 공개 사이트는 동작하도록 분리합니다. 기술별 확정·제안 구분은 [PLAN.md](docs/PLAN.md)를 참고하세요.

## 디렉터리

- `apps/web/`: 공개 Astro 사이트
- `apps/admin/`: 별도 React 관리자
- `apps/api/`: 관리자 서버 API
- `packages/shared/`: 공통 스키마/타입
- `packages/publisher/`: 콘텐츠 검증, 공개본 생성, 반영, 공개 확인
- `deploy/`: 관리자 서버 배포 설정 (예정)
- `.github/workflows/`: CI 및 GitHub Pages 테스트 배포
- `.agents/skills/`: 검토 및 승인된 프로젝트 스킬 (설치 예정)
- `docs/`: 기획/설계/개발 문서

공개 저장소에는 승인된 공개 콘텐츠만 포함합니다. 비공개 초안·토큰·내부 업무 자료는 넣지 않습니다.

## 로컬 개발

Node.js 24.24.0과 npm 11.21.3을 사용합니다. `.nvmrc`와 `package-lock.json`으로 버전을 고정합니다.

```bash
npm ci
npm run dev
npm run check
npm run preview
```

`npm run check`는 lint → typecheck → 콘텐츠 검증 → build → 테스트를 실행합니다. Astro 자체 텔레메트리를 원하지 않는 경우 `ASTRO_TELEMETRY_DISABLED=1` 환경변수를 설정할 수 있습니다(CI는 비활성화).
