# 기술 블로그 개발 계획 및 Agent Skills 적용안
- v1.1 / 2026-12-29
- 1인 개발 + AI 개발 보조 기준 예상 4~7주 (기능·인증 검증에 따라 조정). 작업시간 및 실측 없는 추정이며 현재는 기획 및 GitHub 저장소/Pages 설정 완료, 구현 전 단계.

## 1. 개발 단계
| 단계 | 주요 작업 | 산출물/완료 조건 | 예상 |
|---|---|---|---|
| 0 기획 | 요구사항, 콘텐츠 공개 정책, 디자인 방향/레퍼런스, 추가 기술 확정 | 4개 기획 문서 및 디자인 승인 | 1~2일 |
| 1 초기 환경 | public/private repo, npm workspaces, Astro/React/TS, lint/typecheck, 기본 CI, Skill 검토 | 로컬 빌드, Pages 테스트 배포, 비밀키 미포함 | 1~3일 |
| 2 UI/UX 및 공개 페이지 | 디자인 토큰, 공통 UI, Home/Blog/Projects/About/Search, Markdown, dark mode, 반응형 | 스샷 리뷰, 검색 및 공개 데이터만 렌더 | 4~7일 |
| 3 관리자 보안/CRUD | Workers/Hono/D1, GitHub App, 세션, 글/분류/프로젝트/미디어, 임시저장·미리보기 | 비공개 저장, 인증 및 충돌 테스트 성공 | 5~10일 |
| 4 발행/이력 | 공개 snapshot 커밋, CI, 배포 조회, 예약 Cron, 재시도, 삭제, 변경이력/복원 | 중복 발행 없음, 배포 성공 확인, 실패 복구 | 4~7일 |
| 5 AI/통계/SEO | Provider adapter, human review, GA4 Data API, OG/RSS/sitemap, SEO 설정 | API 실패 대응, AI 자동 공개 금지, 통계 오류 격리 | 3~6일 |
| 6 QA/출시 | e2e, 보안, 접근성, 반응형, 성능, 내용 점검, 운영 문서 | 전 기능 승인 기준 충족, 릴리즈 태그/백업 및 복원 확인 | 2~4일 |
사용자는 관리자 직접 개발을 확정했으므로 기존 CMS를 1차에 연동하지 않는다. P0를 먼저 공개 테스트하고 P1 요청 기능까지 완성 후 정식 출시한다.

## 2. Git 관리·CI/CD
- Public: main 배포, feature/* 브랜치와 PR, 변경 논의와 코드 리뷰. 관리자 API가 발행 콘텐츠를 직접 commit 할 경우 경로 allowlist와 ref 경쟁 검사, 보호 규칙과 App 권한 충돌 PoC. 코드 변경용 PR과 콘텐츠 커밋 분리.
- Private: main에 원본 작성 이력과 미발행 글 보관. 공개 push 금지; 발행 서비스만 공개본 복제. PR이나 브랜치 이름에도 민감정보 넣지 않음.
- CI: npm ci → lint/typecheck → 단위/통합 테스트 → Astro build → Pagefind index → 링크/공개 데이터 검사. CI 권한 최소화, Actions 버전/커밋 검증.
- Pages 배포: public main push + workflow_dispatch, deploy job concurrency, pages:write/id-token:write는 배포 작업에서만. 작업 성공 후 공개 URL 검증.
- Worker 배포: 분리 workflow 또는 Wrangler, 별도 staging; secret 주입(저장소에 평문 금지), migration 검토. 콘텐츠만 변경된 커밋은 Worker 재배포 불필요.
- 커밋 컨벤션 feat/fix/docs/refactor/test/chore/content. 버전 태그와 변경 로그 관리.

## 3. Agent Skills - 사용자 지정 4종
| 스킬 / 원본 | 적용 시점 | 업무 |
|---|---|---|
| taste-skill https://github.com/Leonxlnx/taste-skill | 디자인 방향 및 초기 화면 | 아트 디렉션, 참고 이미지 해석, 브라우저 시각 검토. 블로그와 관리자 성격에 맞는 레이아웃/타이포그래피 제안 |
| ui-ux-pro-max-skill https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | UX 구조 및 디자인 시스템 | 레이아웃, 폰트·색상·간격·반응형, 접근성, 폼/검색/관리 대시보드 UX |
| impeccable https://github.com/pbakaus/impeccable | 구현 후 UI 품질 개선 | 비평, 감사, 계층·타입·색상·동작·UX copy 조정, 세부 완성도 |
| unslop https://github.com/heydamir/unslop | 최종 독립 검토 | 획일적 AI UI 패턴, 불필요한 장식과 과도한 카드·배지·문구 제거, 일관성 확인 |
정확한 패키지 설치 방법은 각 저장소의 현재 README 확인. 설치 전 SKILL.md, 스크립트·네트워크 접근·라이선스를 검토하고 승인된 버전/commit을 고정. unslop의 CC BY 4.0 등 라이선스 표시 의무를 반영. 실제 설치는 하지 않았음.
네 스킬의 지침이 겹치거나 충돌할 수 있으므로 동시 일괄 호출하지 않음. 사용자 설정 > 프로젝트 DESIGN_SYSTEM/AGENTS.md > 각 스킬의 제안 순. 실제 스킬 결과는 사용자 승인과 브라우저/접근성 테스트에 의해 채택. 외부 이미지 및 생성/유료 서비스는 별도 승인.
추가 후보: Astro 문서/컴포넌트 스킬, web-design-guidelines, React 성능 리뷰. 필요 시 검토 후 설치.
커스텀 스킬: blog-post-writer, blog-post-review, blog-seo, blog-deploy, blog-security-review. 공통 작문 템플릿, 실제 검증 규칙, 공개 전 확인, 개인정보·비밀 검사와 배포 실패 보고 포함. 초기에는 필수 4종 리뷰 후 확장.
사용 방식: 프로젝트 범위 .agents/skills 및 AGENTS.md 관리, 버전/라이선스 기록; 해당 작업에만 명시적으로 지정. 도구 설치·실행은 사용자 확인 후 진행.

## 4. 테스트 계획
| 영역 | 인수 테스트 |
|---|---|
| Public | 모바일/PC 내비게이션, 모든 공개 메뉴, 글/프로젝트 상세, 한국어 검색 및 분류, 다크모드, 404, 링크/이미지, sitemap/OG/RSS |
| Admin Auth | 허용 계정/불허 계정, 만료 세션, 직접 API 호출 401/403, CSRF, 로그아웃 |
| Content | 작성/자동저장/충돌/수정/분류 병합/이미지 참조/미리보기/프로젝트·About 편집 |
| Privacy | 비공개 초안/예약/원본 이미지가 공개 repo/build/search/feed에 없는지 확인, 관리자 no-store |
| Publish | 즉시발행, 업데이트, 이전 발행본 보존, 빌드 실패와 재시도, 공개 상태 확인 |
| Schedule | KST↔UTC, 지정 시각 이전 금지, 중복 Cron, 실패/재시도, 취소, revision 고정 |
| History | diff, 복원 새 commit, 공개본 불변, 명시 재발행 |
| Security | 악성 HTML/파일, path traversal, token/secret scan, rate limit, allowlist/repo 권한, MDX 실행 제한 |
| AI | 성공·timeout·비용·안전한 오류, 민감내용 전송 검사, 자동발행 불가 |
| Analytics | 기간·지표·집계 지연, 권한오류·빈 데이터, 관리자 경로 미수집 |
| QA | 360/768/1440px, 키보드 접근성, Lighthouse 테스트, 한국어 콘텐츠 실제 렌더 검증 |

## 5. 리스크 및 대응
- 무료 요금제 한도: 이미지 최적화, 계획 수립, 관리자/AI 요청 제한, 필요하면 비용 승인.
- 예약 시간 지연: Worker cron 5분 제안, Actions 빌드 지연 표시, 고정 revision·재시도; 정각 보장 없음.
- Git 경쟁과 중복: 기대 SHA, idempotency, lease, 원자적 공개 커밋, 충돌 UI.
- 공개 초안 노출: private repo 원본과 public 승인본 분리, 배포 검사. 이미 공개된 이력 제거 어려움.
- AI 오류·보안: provider 검증, 수동 검토, 민감 데이터 외부 전송 금지.
- 외부 서비스 장애: 공개 사이트는 이전 성공 배포 유지. 관리/통계/AI 오류의 독립 처리.
- 공개 권한: GitHub App 최소 권한, 로컬 키/Secret 관리 및 만료/회전, 저장소 승인 전 공식 설정 확인.

## 6. 다음 결정 및 작업
1) 완료: 블로그 이름 `무언가를 알아버렸다`, 계정 `jamie811`, 공개/비공개 저장소 생성 및 Pages GitHub Actions 배포 소스 설정.
2) 관리자 Cloudflare Workers/Hono + D1, GitHub App 사용 여부 확정. 공개/비공개 저장소 분리 준비 완료.
3) 직접 디자인 참고 화면/컬러 및 상단 메뉴형 세부 구성 확정.
4) AGENTS.md 등록. 4개 Skill 검토 및 DESIGN_SYSTEM.md 승인 후 초기 프로젝트·CI 구축.
5) AI 공급자 및 Analytics 연결은 핵심 CRUD/발행 완료 후 확정.
