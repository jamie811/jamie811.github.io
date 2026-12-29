# 기술 블로그 시스템 설계서
- v1.1 / 2026-12-29
- 확정: Astro, React, Tailwind CSS, TypeScript, GitHub Pages, GitHub Actions, 자체 관리자, 한국어.
- 아래 Cloudflare, D1, GitHub App, GA4, Pagefind 등의 구현안은 승인 전 제안이며 기술 검증 후 확정한다.

## 1. 아키텍처
공개 사이트는 정적 Astro 빌드 결과물을 GitHub Pages에 배포한다. 관리자 React UI는 API와 동일 오리진의 Cloudflare Workers 정적 에셋으로 별도 서비스(기본 workers.dev, 도메인은 미정)에 호스팅하여 브라우저 쿠키/CSRF 설정을 단순화한다. GitHub Pages에서 실행하는 백엔드는 없다.
```mermaid
flowchart LR
  V[방문자] --> P[GitHub Pages - Astro]
  A[관리자] --> W[React Admin + Hono Worker]
  W --> D[(D1 운영 메타데이터)]
  W --> G[GitHub App]
  G --> C[Private 콘텐츠 저장소]
  G --> S[Public 사이트 저장소]
  S --> B[GitHub Actions]
  B --> P
  W --> L[AI Provider Adapter]
  W --> GA[GA4 Data API]
  P --> GA
  T[Worker Cron] --> W
```
- 비공개 repo는 콘텐츠 원본과 초안, 예약 버전, 이미지 원본 및 Git 이력을 관리.
- 공개 repo에는 사이트 코드와 승인된 공개 콘텐츠 및 공개에 필요한 이미지만 복제. 비공개 초안은 공개 브랜치에도 저장하지 않는다.
- Worker는 비공개 Git 콘텐츠를 읽고 쓰고, 공개 스냅샷은 최소 경로만 반영한다. GitHub Actions는 공개 저장소의 공개 파일만 빌드한다.
- D1은 세션/예약 작업/배포 상태/감사 로그만 저장하며 게시글 원문은 Git이 정본. D1 백업·작업 복구 절차 필요.
- 관리자 전용 앱은 public repo에 소스가 있어도 배포된 인증 API가 아니라면 권한 없음. 빌드 시 비밀키 포함 금지.

## 2. 저장소 및 디렉터리
Repository A: `jamie811/jamie811.github.io` (Public, GitHub Pages)
```
.github/workflows/{ci,deploy-pages}.yml
.agents/skills/
apps/web/
  src/{components,layouts,pages,content,styles}/
  src/content.config.ts
  public/images/
  astro.config.mjs
apps/admin/
  src/{features,components,api,styles}/
apps/api/
  src/{routes,services,auth,jobs}/
  migrations/
  wrangler.toml
packages/shared/
  src/{schemas,types,constants}/
docs/{PLAN,REQUIREMENTS,ARCHITECTURE,DEVELOPMENT_PLAN,DESIGN_SYSTEM}.md
AGENTS.md
package.json
package-lock.json
README.md
```
모노레포 npm workspaces 제안. 사용자 사이트 예정 URL은 `https://jamie811.github.io/` (도메인 루트)이며 Astro site/base 및 검색·이미지 URL을 검증한다.
Repository B: `jamie811/tech-blog-content` (Private)
```
posts/<post-id>/index.md
projects/<project-id>/index.md
pages/about.md
taxonomy/categories.yml
taxonomy/tags.yml
settings/site.yml
media/<content-id>/<image-id>.webp
archive/
```
공개 repo의 apps/web/src/content/{blog,projects}와 apps/web/public/images 경로에는 허용된 공개본만 동기화. 공개 프로젝트/소개도 동일 원칙 적용. .env, .dev.vars 등은 gitignore, 예시는 값 없이 관리. 두 저장소는 실제 생성되었으며, 위 디렉터리는 목표 구조이다.

## 3. 콘텐츠 모델 (초안)
| 필드 | 형식 | 규칙 |
|---|---|---|
| id | UUID | 불변 내부 식별자 |
| slug | string | 공개 URL, 타입별 유일, 발행 후 기본 불변 |
| title | string | 필수 |
| description | string | 필수 요약 |
| categoryId | string | 유효한 카테고리 ID |
| tagIds | string[] | 중복 제거, 유효 참조 |
| createdAt/updatedAt | ISO UTC | 서버 생성 |
| cover | object/null | path, alt |
| featured | boolean | 기본 false |
| seo | object | title, description, ogImage, canonical(필요 시) |
| body | Markdown | 파일 frontmatter 아래 본문 |
| publishedAt | ISO UTC/null | 공개본 메타데이터, 최초 발행 이후 유지 |
| sourceRevision | Git commit SHA | 공개 스냅샷 추적용 |
Private 글 상태는 archive 여부 및 공개 snapshot 비교로 판별. 원본 작성 버전과 공개 revision을 별도 저장.
프로젝트: id, slug, title, description, periodStart/End(선택), role, stack[], cover, links[], featured, SEO, body.
카테고리/태그: id(불변), slug, name, description, order(선택). 삭제 전 사용처 검사.
설정: name, description, author(공개 정보), links, timezone(Asia/Seoul), defaultSeo. 초기 블로그명은 `무언가를 알아버렸다`.

## 4. D1 운영 테이블 제안
| 테이블 | 주요 필드 |
|---|---|
| sessions | token_hash PK, github_user_id, expires_at, created_at |
| oauth_states | state_hash PK, verifier(필요 시 보호), expires_at, used_at |
| publish_jobs | id PK, content_type, content_id, action, source_revision, scheduled_at_utc, status, attempts, next_attempt_at, lease_until, idempotency_key UNIQUE, public_commit_sha, error_code, timestamps |
| deployments | id PK, public_commit_sha, run_id, status, started_at, completed_at, url |
| audit_events | id PK, actor_id, action, target_id, revision, result, created_at |
| analytics_cache | query_key PK, aggregate_json, fetched_at, expires_at |
작업 상태: queued/processing/building/succeeded/failed/cancelled. expired lease 회수 및 조건부 update로 동시 실행 방지. 스키마 마이그레이션 및 백업 테스트 필수. 운영 데이터와 콘텐츠 본문의 DB 중복 저장을 피한다.

## 5. API 설계 (관리자 same-origin)
| Method + Path | 기능 |
|---|---|
| GET /auth/github, /auth/callback | GitHub App 사용자 인증 |
| GET /api/session; POST /api/logout | 세션 확인·폐기 |
| GET/POST /api/posts | 목록/생성 |
| GET/PATCH/DELETE /api/posts/:id | 조회/수정(기대 revision)/논리 삭제 |
| POST /api/posts/:id/preview | 비공개 안전 미리보기 |
| POST /api/posts/:id/publish | revision 지정 즉시 발행 작업 생성 |
| POST /api/posts/:id/schedule | revision 및 UTC 예정시각 지정 |
| GET /api/jobs; GET /api/jobs/:id | 작업 상태 |
| POST /api/jobs/:id/cancel; POST /api/jobs/:id/retry | 취소/재시도 |
| POST/GET /api/media; DELETE /api/media/:id | 업로드/목록/참조 검사 후 삭제 |
| GET/POST/PATCH/DELETE /api/categories, /api/tags | 분류 관리 (수정/삭제는 /:id) |
| GET /api/posts/:id/history; GET /api/posts/:id/history/:revision | 이력/차이 |
| POST /api/posts/:id/restore | revision을 새 private 커밋으로 복원 |
| POST /api/ai/{draft,outline,revise,suggest} | AI 작성 보조 |
| GET /api/analytics | 기간별 통계 |
| GET/PATCH /api/settings | 사이트 공개 설정 |
| GET/POST/PATCH/DELETE /api/projects | 프로젝트 관리 (상세는 /:id) |
| GET/PATCH /api/about | 프로필 편집 |
모든 /api 경로 인증/권한, 입력 검증, CSRF(변경 요청), body size/rate 제한. 400/401/403/404/409/413/429/502/503 명확히 처리. 응답 에러는 code/message/requestId, 로그는 시크릿/본문 제외. 발행 요청은 idempotency key를 사용하며 202 + jobId 반환.

## 6. 인증 및 비밀 관리
GitHub App 사용자 인증으로 서버에서 계정 ID를 확인, 관리자 numeric ID allowlist와 대조. OAuth state 일회 검증, PKCE 지원 여부 확인 및 적용 가능하면 사용. 인증 사용자 토큰은 필수 호출 후 폐기하는 것을 우선, 지속 보관 시 암호화 및 만료 검증. 세션은 무작위 토큰의 hash를 D1에, 쿠키는 HttpOnly/Secure/SameSite 및 만료 설정. 변경 요청에는 CSRF 토큰과 Origin 검증.
서버 Git 작업은 GitHub App을 지정한 두 repo에만 설치하여 Contents R/W 및 필요 Actions Read 등 최소 권한, 단기 installation token을 사용한다. 서버는 허용 경로를 엄격히 검증; 임의 저장소/API proxy 금지. 키(App private key, client secret, AI key, GA credential)는 Workers Secret으로 관리, 공개 repo·브라우저 번들에 포함 금지. 관리자 접속 URL 비공개가 보안 수단은 아님.

## 7. 작성·발행·예약 흐름
1. 편집 저장: private Git에 기대 SHA와 함께 커밋(충돌 409). 새 편집은 기존 공개본에 영향 없음.
2. 발행: 관리자 승인한 revision과 관련 media·분류를 검증. public repo에 글/필요 이미지/분류를 한 커밋으로 반영(멀티파일 원자적 Git tree + ref 비교, 충돌 재검증). 무관한 파일 덮어쓰기 금지.
3. public main push로 Actions 빌드. 작업은 공개 commit SHA를 추적하며 GitHub Actions 성공/실패 확인 및 배포 URL 반영; 성공 이전에는 공개 완료로 표시하지 않음. 빌드 실패 시 이전 성공 배포 유지.
4. 예약: 시간 KST 입력→UTC 저장, revision 고정, Cron 제안 5분(정시 보장 없음). D1에서 예정 시각 이전 실행 금지, atomic lease, idempotency, 제한 횟수 재시도/backoff. 처리 중 crash 시 public commit의 작업 ID를 확인해 중복 반영 방지. 예약 시간 수정·본문 변경은 관리자가 명시적으로 재예약. 오래된 미발행 작업 안내.
5. 삭제/비공개: 예약 취소, private 논리 보관, public 파일 제거 커밋 및 배포. 배포 성공 확인. 이전 공개 Git 이력·검색 캐시 완전 삭제 불가.
6. 복원: private history에서 revision을 새 커밋으로 복사, 공개 재발행은 별도 승인.

## 8. 미리보기·미디어·검색
관리자 편집기는 Markdown 입력/렌더가 기본이며 코드 블록, 표, 링크, 이미지, 수식 등은 실제 Astro 렌더와 테스트. 임의 MDX 코드 실행 금지; 개발자가 승인한 MDX만 빌드. preview는 인증된 same-origin API 또는 안전한 클라이언트 렌더, no-store; AI 출력 및 HTML sanitize, 외부 이미지 정책 검토.
이미지는 private 업로드 후 확장자·실제 포맷·크기 검증 및 최적화, 공개할 때 필요한 승인 이미지 복제. 2MB 초기 제한, 전체 저장소/사이트 용량 모니터링. 삭제 전 참조 검사. Pagefind는 공개 build 결과만 인덱싱, 한국어 형태/부분 검색을 검증하여 필요 시 별도 한국어 인덱싱 방식 검토.

## 9. AI/통계
AI provider adapter: generateOutline/generateDraft/revise/suggestMetadata; 모델/공급자 미정. 관리자 검토 후 적용, AI 생성 결과는 명시 저장 및 발행. 공개된 코드나 개인 메모의 민감정보를 외부로 보내지 않는다. 로컬 LLM은 기존 개인 서버에서 선택적으로 실행하되 사설 접근/인증 게이트웨이 검증 후 연결; 인터넷에 그대로 노출하지 않음. 타임아웃·취소·토큰 제한·요청 한도·비용 확인.
GA4는 공개 사이트에서만 수집 및 개인정보/동의 정책 확인, Analytics Data API는 서버에서 읽기 전용 서비스 계정으로 호출, 짧은 aggregate cache와 last updated 표시. 지표 정의(views, activeUsers, sessions), 7/30/90일, 인기 경로; 집계 지연과 미수집 가능성 안내. 분석 오류는 공개 사이트 및 글 관리와 독립.

## 10. 운영/근거 문서
- GitHub Pages 배포: https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
- Pages 한도: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits (최종 사이트 1GB, 월 100GB soft bandwidth)
- Astro GitHub 배포: https://docs.astro.build/en/guides/deploy/github/
- GitHub App installation token: https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation
- Cloudflare Cron UTC: https://developers.cloudflare.com/workers/configuration/cron-triggers/
- Cloudflare Workers 한도: https://developers.cloudflare.com/workers/platform/limits/
- GA4 Data API: https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart
- GitHub Actions scheduling 주의: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule
요금 및 한도는 실제 개발 시점 재검증. AI API/도메인/비공개 Actions 추가 사용량은 비용이 발생할 수 있음.
