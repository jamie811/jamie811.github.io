# 해 뜰 때까지

실무와 개인 프로젝트에서 만난 문제를 어떻게 풀었는지 기록하는 기술 블로그입니다. 글을 쓰고 발행하는 도구도 직접 설계해 함께 공개합니다.

- 공개 주소: https://techlog.bytawan.com/
- 공개 저장소: `jamie811/jamie811.github.io`
- 비공개 콘텐츠 저장소: `jamie811/tech-blog-content`

## 설계에서 신경 쓴 점

- 공개 블로그와 관리자를 나눴습니다. 관리자 서버가 꺼져도 블로그는 그대로 열리고, GitHub 화면에서 글을 올릴 수 있습니다.
- 초안은 비공개 저장소에 둡니다. 발행할 때 필요한 내용만 골라 공개하므로 초안과 메모가 섞이지 않습니다.
- 글은 검사와 전체 빌드를 통과해야 공개됩니다. 깨진 링크나 이미지가 있는 글은 사이트에 올라가지 않습니다.
- 검색은 한국어에 맞춰 직접 만들었습니다. 조사와 띄어쓰기가 달라도 글을 찾습니다.

기술별 선택 이유는 [PLAN.md](docs/PLAN.md) 5장에 있습니다.

## 진행 상황

공개 블로그(1단계)의 화면, 검색, 검색 노출 설정, 발행 기능을 만들고 첫 글 세 편과 함께 공개했습니다. 관리자(2단계)의 초기 실행 환경과 배포 설정을 구현했으며, 실제 서버 배포 및 검증을 진행할 예정입니다.

## 기획 문서

| 문서 | 내용 |
|---|---|
| [PLAN.md](docs/PLAN.md) | 프로젝트 기획 및 방향 |
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | 기능 명세 및 인수 기준 |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 시스템 및 데이터 설계 |
| [DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md) | 개발 단계, 테스트, 위험 관리 |
| [SETUP_CHECKLIST.md](docs/SETUP_CHECKLIST.md) | 초기 설정과 공개 전 점검표 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 개발 규칙 |
| [STAGE_1_1_REPORT.md](docs/STAGE_1_1_REPORT.md) | 초기 환경 검증 기록 |
| [STAGE_1_2_REPORT.md](docs/STAGE_1_2_REPORT.md) | 발행 권한 검증 기록 |
| [STAGE_1_3_REPORT.md](docs/STAGE_1_3_REPORT.md) | 콘텐츠 schema 검증 기록 |
| [DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | 색, 글자, 배치 기준 |
| [STAGE_1_4_REPORT.md](docs/STAGE_1_4_REPORT.md) | 디자인과 화면 검증 기록 |
| [STAGE_1_5_REPORT.md](docs/STAGE_1_5_REPORT.md) | 한국어 검색 비교와 검증 기록 |
| [STAGE_1_6_REPORT.md](docs/STAGE_1_6_REPORT.md) | 검색 노출, 크롤러 정책, 404 검증 기록 |
| [STAGE_1_7_REPORT.md](docs/STAGE_1_7_REPORT.md) | 발행 검증 기록 |
| [STAGE_2_1_REPORT.md](docs/STAGE_2_1_REPORT.md) | 관리자 초기 환경·배포 검증 기록 |

## 기술 스택

- 공개 사이트: Astro · React · TypeScript · Tailwind CSS · GitHub Pages · GitHub Actions
- 관리자(직접 개발): React · Vite · Node.js · Hono · SQLite · Docker Compose · Ollama

관리자는 개인 리눅스 서버에서 운영합니다.

## 디렉터리

- `apps/web/`: 공개 Astro 사이트
- `apps/admin/`: 별도 React 관리자
- `apps/api/`: 관리자 서버 API
- `packages/shared/`: 공통 스키마/타입
- `packages/publisher/`: 콘텐츠 검증, 공개본 생성, 반영, 공개 확인
- `deploy/`: 관리자 서버 배포 설정([실행 절차](deploy/README.md))
- `.github/workflows/`: CI 및 GitHub Pages 테스트 배포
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
