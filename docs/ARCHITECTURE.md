# 기술 블로그 시스템 설계서

- 버전: v2.3 / 2026-12-29
- 기술별 선택 이유와 확정 여부는 PLAN.md 5장에 있다.

## 1. 설계 원칙

1. 공개와 운영을 분리한다. 개인 서버가 멈춰도 블로그는 계속 열린다.
2. 발행 경로는 하나다. GitHub에서 직접 실행할 때와 관리자에서 실행할 때 같은 workflow를 쓴다. 검사 규칙을 한 곳에서만 관리하면 된다.
3. 콘텐츠 정본은 비공개 Git이다. 수정 이력이 모두 남고 어디서든 복원할 수 있다. SQLite는 편집 중인 내용과 운영 기록만 가진다.
4. 외부에서 서버로 들어오는 포트를 열지 않는다. 서버가 먼저 바깥으로 연결하므로 공격받을 입구가 줄어든다.
5. 같은 서버의 서비스를 서로 믿지 않는다. 한 서비스가 뚫려도 다른 서비스로 번지지 않게 한다.

## 2. 전체 구조

```mermaid
flowchart LR
  V[방문자] --> P[GitHub Pages<br/>공개 블로그]

  A[관리자 브라우저] --> CF[Cloudflare Access + Tunnel]

  subgraph SERVER[개인 서버]
    CFD[cloudflared] --> API[관리자 UI + API]
    API --> DB[(SQLite)]
    API --> O[Ollama]
    BK[백업 작업] --> DB
  end

  CF --> CFD
  API -->|읽기·저장·발행 요청| PR[비공개 콘텐츠 저장소]
  PR -->|검증·빌드 후 커밋| PU[공개 사이트 저장소]
  PU -->|Pages 배포| P
  BK --> R[외부 백업 저장소]
```

`cloudflared`는 개인 서버에서 Cloudflare로 나가는 연결만 만든다.

## 3. 구성 요소

| 구성 요소 | 위치 | 역할 | 멈췄을 때 |
|---|---|---|---|
| 공개 블로그 | GitHub Pages | 정적 페이지, 검색, 데모 | 방문자 접속 불가(GitHub 장애) |
| 비공개 저장소 | GitHub | 원본, 이력, 발행 workflow | 저장·발행 불가, 공개 사이트 정상 |
| 공개 저장소 | GitHub | 코드, 승인된 공개본 | 배포 불가, 기존 사이트 유지 |
| 관리자 | 개인 서버 | 작성, 미리보기, 작업 관리 | GitHub 화면에서 발행 가능, 예약도 실행됨 |
| Ollama | 개인 서버 | AI 제안 | AI 버튼만 비활성화 |
| Tunnel·Access | Cloudflare | 외부 접속과 1차 인증 | Tailscale로 비상 접속 |

## 4. 개인 서버

사양: Ryzen 5 5600X(6코어 12스레드), RAM 32GB, RTX 3060 12GB, Linux LTS

### 4.1 컨테이너 구성

**2-1 초기 실행 환경(현재 구현):** `deploy/compose.yml`은 `blog-admin` Compose 프로젝트의 API/UI 컨테이너 하나만 실행한다. `blog-admin_private`는 내부 전용 네트워크, `blog-admin_data`는 별도 데이터 볼륨이다. 호스트 포트, Docker 소켓, 기존 프로젝트의 데이터/비밀값/네트워크를 연결하지 않는다. UID/GID 1000, 읽기 전용 루트, 최소 권한, 1GB/2CPU, healthcheck를 사용한다. SQLite·로그인·Tunnel·백업은 도입하지 않았다. 관리자 화면과 health는 내부에서만 테스트한다.

아래는 후속 단계의 목표 구조이며 현재 서버 디렉터리를 이동하거나 기존 서비스를 재설치하지 않는다.

```
/srv/blog-admin/
  compose.yml          # api, cloudflared, backup
  secrets/             # 디렉터리 700, 파일 600, Git 제외
  data/admin.sqlite    # WAL 모드, 로컬 디스크
  data/uploads/        # Git에 저장하기 전 이미지
/srv/ai/
  compose.yml          # ollama. 서비스별 네트워크에 각각 연결
```

| 컨테이너 | 외부 포트 | 자원 한도(초깃값) |
|---|---|---|
| `api` (UI 정적 파일 포함) | 없음 | 메모리 1GB, CPU 2 |
| `cloudflared` | 없음 | 메모리 256MB |
| `backup` | 없음 | 메모리 256MB |
| `ollama` | 없음 | GPU 사용, RAM 한도는 다른 프로젝트와 함께 결정 |

- 로컬 개발 API는 `127.0.0.1`에만 바인딩한다. 2-1 서버 컨테이너는 포트를 게시하지 않는다. Tailscale/Access 접근은 인증 단계에서 별도 구성한다.
- `secrets/`의 소유자는 컨테이너 실행 사용자와 맞춘다. 서비스마다 필요한 파일만 읽기 전용으로 연결한다.
- 컨테이너는 root가 아닌 사용자로 실행하고 파일 시스템은 가능한 한 읽기 전용으로 둔다.
- 재부팅 후 자동 시작되도록 `restart: unless-stopped`를 사용한다.

### 4.2 다른 서비스와의 격리

2-1에서는 Ollama 연결을 만들지 않는다. 기존 공유 AI 네트워크와 포트 설정은 그대로 두고, 향후 생성 API만 허용하는 프록시를 중간에 두는 방식으로 연결을 설계한다. 프록시의 블로그 쪽 네트워크와 Ollama 쪽 네트워크를 분리하고, 관리자 컨테이너가 Ollama 관리 API나 다른 서비스에 직접 도달하지 못하도록 시험한다. 기존 Ollama 네트워크/환경변수 변경은 실제 현황 확인 후 별도 승인한다.

이 서버에서는 외부에 공개되는 다른 웹 서비스도 운영할 예정이다. 같은 Docker 네트워크의 컨테이너는 서로 접속할 수 있으므로 **공용 네트워크 하나를 함께 쓰지 않는다.**

```mermaid
flowchart LR
  subgraph N1[ai-blog 네트워크]
    API[블로그 관리자 API]
  end
  subgraph N2[ai-other 네트워크]
    OT[다른 서비스]
  end
  API --> O[Ollama]
  OT --> O
```

| 대상 | 분리 방법 |
|---|---|
| AI 네트워크 | 블로그는 별도 내부 네트워크에서 생성 전용 프록시를 통해 공유 Ollama에 접속(후속 단계). 다른 서비스 연결은 별도 승인 없이 변경하지 않음 |
| 외부 접속 | 서비스별로 Tunnel과 `cloudflared`를 따로 운영 |
| 데이터 | 서비스별 디렉터리, 볼륨, 실행 사용자 분리 |
| 비밀값 | 서비스별 GitHub App과 비밀 파일 사용 |
| 권한 | Docker 소켓을 컨테이너에 연결하지 않음. `privileged` 사용 금지 |

남는 위험: Ollama에는 인증이 없어 연결된 서비스는 모델 삭제 같은 관리 기능도 호출할 수 있다. 외부 공개 서비스를 연결하기 전에 생성 API만 허용하는 내부 프록시를 둔다. 컨테이너는 커널을 공유하므로 완전한 격리는 아니며, OS와 Docker 업데이트를 유지한다.

### 4.3 배포

1. 공개 저장소의 GitHub Actions가 테스트 후 이미지를 빌드해 GHCR에 올린다.
2. 서버에서 `deploy.sh`를 실행해 지정한 이미지 digest를 받는다.
3. 2-1은 DB가 없으므로 이미지 pull → 재시작 → 상태 확인 → 성공 digest 기록 순서다. 실패하면 직전 이미지로 복구한다. 처음 실패한 경우 해당 서비스 컨테이너만 제거한다.
4. SQLite 도입 이후에는 DB 백업과 마이그레이션·복구 절차가 추가되어야 한다. 이미지 롤백만으로 DB 호환성을 보장하지 않는다.

GitHub가 개인 서버에 접속하지 않는 방식이라 SSH 키를 GitHub에 맡길 필요가 없다. 공개 저장소에 self-hosted runner를 연결하면 외부 PR의 코드가 서버에서 실행될 수 있으므로 사용하지 않는다.

### 4.4 Ollama 공유 규칙

- Ollama 로컬 API에는 인증이 없다. 외부 포트와 Tunnel에 노출하지 않는다. 기존 루프백 포트는 2-1에서 변경하지 않으며, 블로그의 실제 AI 호출은 후속 단계에서 프록시를 통해 구현한다.
- 로컬에서만 쓰므로 Ollama의 클라우드 기능을 끄고, 시작 로그에서 꺼졌는지 확인한다.
- RTX 3060 12GB에서는 모델 하나씩 사용하는 것을 기본으로 한다: `OLLAMA_MAX_LOADED_MODELS=1`, `OLLAMA_NUM_PARALLEL=1`
- 다른 프로젝트와 모델이 다르면 교체 시간이 생긴다. 가능하면 같은 모델을 쓴다.
- 관리자는 AI 요청을 한 번에 하나만 보내고 `keep_alive`를 짧게 둔다.

#### 모델 후보 (용량은 2026-12 조사값, 도입 시 재확인)

| 모델 | 4bit 용량 | 비교할 점 |
|---|---|---|
| `gemma4:12b` | 약 8GB | 한국어 문장 품질 |
| `qwen3.5:9b` | 약 6.6GB | 속도, 긴 글 처리 여유 |

실제 글 10개로 한국어 자연스러움, 사실 왜곡, 응답 시간을 비교해 고른다.

## 5. 외부 접속과 인증

```
브라우저 → Cloudflare Access(본인 이메일만) → Tunnel → API(Access 토큰 검사) → GitHub 로그인 세션
```

1. Access: 허용 이메일 1개, 기본 거부. 관리자 주소 전체에 적용한다.
2. API: `Cf-Access-Jwt-Assertion`의 서명, audience, issuer, 만료를 매 요청 검사한다.
3. 앱 로그인: GitHub App 사용자 인증 후 숫자 ID를 허용 목록과 비교한다. state와 PKCE를 검사한다. 확인이 끝난 사용자 토큰은 보관하지 않는다.
4. 세션: 임의 토큰의 해시만 DB에 저장한다. 쿠키는 `__Host-` 접두사, HttpOnly, Secure, SameSite=Lax. 유효기간 7일.
5. 변경 요청: CSRF 토큰과 Origin을 검사한다.

Tailscale 비상 접속은 별도 설정으로만 Access 검사를 대체하며, 이 경우에도 앱 로그인은 생략하지 않는다.

Cloudflare 응답 제한: 원본 서버가 약 120초 동안 응답하지 않으면 524 오류가 난다. AI 응답은 스트리밍하고 15초마다 연결 유지 신호를 보낸다.

## 6. GitHub 권한

용도별로 자격 증명을 나눈다.

| 자격 증명 | 대상 저장소 | 권한 | 보관 위치 |
|---|---|---|---|
| 관리자 App | 비공개 | Contents 읽기·쓰기, Actions 읽기·쓰기 | 개인 서버 |
| 발행 App | 공개 | Contents 읽기·쓰기 | 비공개 저장소 Secrets |

`Contents` 쓰기 권한은 저장소 전체에 적용되며 특정 폴더로 제한되지 않는다. 따라서 허용 경로는 9.2의 반영 작업이 직접 검사한다.

관리자 서버가 뚫려도 공개 저장소에 직접 쓰지 못한다. 다만 발행 workflow를 호출할 수는 있으므로, 관리자 App에는 `Workflows` 권한을 주지 않아 검증 절차 자체를 바꾸지 못하게 한다. 공개 저장소의 배포 상태는 공개 API로 조회한다.

공개 저장소의 `main`은 보호하되 발행 App의 콘텐츠 커밋만 예외로 둔다. 예외 설정이 실제로 동작하는지 1단계 초반에 시험한다.

## 7. 저장소 구조

### 7.1 공개: `jamie811/jamie811.github.io`

```
.github/workflows/
  ci.yml               # 코드 검사
  deploy-pages.yml     # 블로그와 데모 배포
  admin-image.yml      # 관리자 이미지 빌드 (2단계)
apps/web/
  src/content/
    posts/<id>/{index.md, *.webp}
    projects/<id>/{index.md, *.webp}
    pages/about/{index.md, *.webp}
    taxonomy/{categories,tags}.yml
    settings/site.yml
    manifest.json      # 공개 저장소에 반영된 콘텐츠 목록
  src/content.config.ts
apps/admin/            # React UI, 데모 빌드 포함
apps/api/              # Hono 서버, DB migrations
packages/shared/       # schema, 타입
packages/publisher/    # 검증·공개본 생성 CLI
deploy/                # compose 예시, deploy.sh, 백업 스크립트
docs/
```

이미지를 `public/`이 아니라 콘텐츠 옆에 둔다. Astro는 `public/`의 이미지를 최적화하지 않는다.

### 7.2 비공개: `jamie811/tech-blog-content`

```
.github/workflows/
  validate.yml         # push마다 검증
  publish.yml          # 수동 실행 또는 관리자 호출
  publish-attempt.yml  # 발행 1회. publish.yml이 최대 3회 부른다
  schedule.yml         # 예약 확인 (4단계)
posts/<id>/{index.md, *.webp}
projects/<id>/{index.md, *.webp}
pages/about/index.md
taxonomy/{categories,tags}.yml
settings/site.yml
schedules/<schedule-id>.json   # 대기 중인 예약 (4단계)
templates/{post,project}.md
```

이미지는 각 콘텐츠 폴더에 두고, 보관 여부는 `status: archived`로 표시한다. 1단계에서는 직접 넣은 `png`, `jpg`도 허용한다.

## 8. 콘텐츠 모델

### 8.1 글

| 필드 | 형식 | 규칙 |
|---|---|---|
| `id` | string | 불변. 폴더 이름과 같음. 예: `20270105-pages-publish` |
| `status` | enum | `draft`, `published`, `archived` |
| `slug` | string | 글 안에서 유일. 최초 발행 후에는 바꾸지 않는 것이 원칙. 꼭 바꿔야 하면 이전 값을 `previousSlugs`에 추가 |
| `previousSlugs` | string[] | 이전 주소마다 이동 페이지 생성. 다른 글이 재사용할 수 없음 |
| `title`, `description` | string | 필수. `description`은 목록과 검색 결과에 쓰는 소개 |
| `summary` | string, 선택 | 글의 결론을 담은 핵심 요약 1~3문장. 본문에 있는 내용만 쓰며 `description`을 그대로 복사하지 않음. 발행할 때 없으면 경고 |
| `categoryId` | string | 분류 파일에 존재해야 함 |
| `tagIds` | string[] | 중복 없음, 분류 파일에 존재 |
| `createdAt` | ISO UTC | 필수 |
| `updatedAt` | ISO UTC | 독자에게 의미 있는 수정일 때만 변경. 화면, JSON-LD, sitemap에 같은 값 사용 |
| `references` | object[], 선택 | `title`, `url`(https), `publisher`(선택), `accessedAt`(선택). 실제로 확인한 자료만 |
| `technologyVersions` | object[], 선택 | `name`, `version`. 직접 실행한 환경만 |
| `relatedPosts` | id[], 선택 | 직접 고른 관련 글, 최대 3개. 자기 자신과 중복 금지. 없으면 같은 태그·카테고리에서 자동 선택 |
| `cover` | object, 선택 | `src`, `alt` |
| `featured` | boolean | 기본 false |
| `seo` | object, 선택 | `title`, `description`, `ogImage`, `canonical` |
| `notes` | string, 선택 | 작성자 메모. 공개본에서 제거 |

공개본에는 화면에 필요한 필드만 남긴다. `status`와 작성자 메모, 본문의 HTML 주석, 쓰지 않는 이미지는 제거한다. `relatedPosts`에서 공개되지 않은 글의 ID도 제거해 초안의 존재가 드러나지 않게 한다. 나중에 비공개로 전환된 관련 글은 빌드할 때 표시하지 않는다.

#### 중복해서 저장하지 않는 값

- 작성자: `settings/site.yml`의 `author`(표시 이름, 소개 페이지 주소, 외부 프로필)를 모든 글에서 사용한다. 표시 이름은 `Tawan`이다.
- 최초 발행일: 8.3의 manifest에서 읽는다. frontmatter에 `publishedAt`을 두지 않는다.

주소 변경의 한계: GitHub Pages에서는 서버의 301 이동을 설정할 수 없다. Astro의 정적 이동 페이지(meta refresh)를 만들고 canonical은 새 주소로 지정한다. 이전 주소는 sitemap과 검색 색인에서 뺀다.

### 8.2 프로젝트

글의 공통 필드(`summary`, `references`, `technologyVersions` 포함)에 `periodStart`, `periodEnd`, `role`, `stack[]`, `links[]`, `demoUrl`을 추가한다. `role`은 필수다. 기간은 `"2027-01"`처럼 따옴표로 감싼 연-월이다. `categoryId`는 쓰지 않는다.

소개 페이지(`pages/about`)는 `id`, `status`, `title`, `description`, `createdAt`이 필수이고 `summary`, `updatedAt`, `seo`, `notes`를 선택으로 쓴다. 페이지는 `about`만 허용한다.

### 8.3 공개 manifest

```json
{
  "schemaVersion": 1,
  "items": [
    {
      "type": "post",
      "id": "20270105-pages-publish",
      "state": "live",
      "slug": "pages-publish",
      "sourceRevision": "<비공개 저장소 commit SHA>",
      "contentHash": "<sha256>",
      "firstPublishedAt": "2027-01-05T03:00:00Z",
      "lastPublishedAt": "2027-01-05T03:00:00Z"
    },
    {
      "type": "post",
      "id": "20270103-old-post",
      "state": "withdrawn",
      "sourceRevision": "<비공개로 전환한 commit SHA>",
      "firstPublishedAt": "2027-01-03T03:00:00Z"
    }
  ]
}
```

발행일은 여기에만 기록한다. 최초 발행일은 재발행해도 바뀌지 않는다. 비공개 전환 시 항목을 지우지 않고 `withdrawn`으로 바꾼다. slug와 해시는 지우고 ID, 마지막 revision, 최초 발행일만 남겨 날짜 유지와 9.3의 되돌림 방지에 쓴다. manifest는 저장소에만 두고 사이트 배포물에는 넣지 않는다. 민감정보 때문에 이력까지 지울 때는 이 항목도 삭제한다. 공개본의 `sourceRevision`은 비공개 저장소의 내용을 드러내지 않는다.

`contentHash`는 대상 폴더의 파일을 이름순으로 정렬해 `이름\0파일 SHA-256\n`을 이어 붙인 값의 SHA-256이다. 운영체제에 따라 값이 달라지지 않도록 줄바꿈은 LF로 고정한다(`.gitattributes`).

### 8.4 분류와 사이트 설정

- 분류: `id`, `name`, `description`(선택). `id`는 공개 주소의 필터 값으로도 쓰므로 바꾸지 않는다. 순서는 파일에 적은 순서를 따른다.
- 사이트 설정: `name`, `description`, `timezone`, `author`(필수), `links`, `defaultSeo`(선택). 사이트 주소와 `noindex`는 콘텐츠가 아니라 `apps/web/site.config.mjs`에서 관리한다.

### 8.5 schema와 검증기

schema는 `packages/shared` 한 곳에 두고 Astro, 검증기, 관리자가 함께 쓴다. 원본용과 공개용을 나누며, 정의하지 않은 항목은 모두 거부한다.

`packages/publisher`의 검증기는 파일 사이의 관계를 검사한다: 중복 slug와 이전 slug, 없는 분류·관련 글, 이미지 누락과 대체 텍스트, 이미지 형식·크기, 외부 이미지, 본문 HTML, 비밀값 모양, 폴더와 ID 불일치. 공개본에서는 manifest의 해시와 slug도 비교한다.

```bash
node packages/publisher/src/cli.ts source ../tech-blog-content  # 비공개 원본
npm run content:check                                           # 공개본
```

비밀값 검사는 흔한 모양만 찾으므로 사람의 확인을 대신하지 않는다. 사진에 위치정보(EXIF, XMP)가 있으면 오류로 처리한다. 촬영 기기 같은 다른 정보는 막지 않는다.

## 9. 발행 절차

### 9.1 workflow 입력

| 입력 | 예 | 설명 |
|---|---|---|
| `targets` | `post/20270105-example, taxonomy/tags` 또는 `[{"type":"post","id":"...","action":"publish"}]` | `type`: post, project, page, taxonomy, settings / `action`: publish, unpublish |
| `action` | `publish`, `unpublish` | `targets`를 짧은 형식으로 적었을 때의 동작 |
| `check_only` | boolean | 검사와 빌드만 하고 공개하지 않음 |
| `revision` | commit SHA, 선택 | 발행할 정확한 버전. 비우면 실행 시점의 비공개 `main` |
| `job_id` | UUID, 선택 | 관리자 작업 추적용. `run-name`에 표시 |

### 9.2 처리 순서

발행 workflow를 검증 작업과 반영 작업으로 나눈다. 빌드에는 외부 npm 패키지가 실행되므로 공개 저장소 쓰기 토큰을 주지 않는다. 검증 작업은 다시 원본 검사(`prepare`)와 사이트 빌드(`build`)로 나눈다. 빌드 작업은 비공개 원본에 접근할 수 없으므로 초안이 배포물에 섞일 경로가 없다.

```mermaid
sequenceDiagram
  participant U as 사람 또는 관리자
  participant V as 검증 작업<br/>쓰기 토큰 없음
  participant W as 반영 작업<br/>발행 App 토큰
  participant S as 공개 저장소
  participant G as GitHub Pages
  U->>V: targets, revision 전달
  V->>V: revision과 되돌림 검사
  V->>S: 최신 main 내려받기
  V->>V: 콘텐츠 검증, 공개본 생성, 전체 빌드, 유출 검사
  alt 실패
    V-->>U: 실패 원인. 공개 저장소 변경 없음
  else 성공
    V->>W: 공개본, 기준 commit, 해시
    W->>W: 해시, 경로, diff 검사
    W->>S: 한 커밋으로 반영
    S->>G: 배포
    U->>G: release.json으로 공개 버전 확인
  end
```

#### 검증 작업

- 비공개 저장소는 읽기만 한다. 콘텐츠는 데이터로만 다루고 그 안의 코드, 스크립트, MDX를 실행하지 않는다.
- 검증 도구와 빌드 코드는 공개 저장소 `main`의 `packages/publisher`를 사용한다. PR 브랜치나 비공개 저장소의 스크립트는 사용하지 않는다.
- 공개본, 기준이 된 공개 commit SHA, 파일별 SHA-256을 artifact로 넘긴다. 보관 기간은 1일이다.

#### 반영 작업

- 이 작업에서만 발행 App 토큰을 만든다. `npm install`이나 사이트 빌드를 하지 않는다.
- 반영 직전의 검사 코드도 공개 저장소 `main`에서 가져온다. 비공개 저장소의 스크립트를 쓰면 관리자 서버가 침해됐을 때 검사를 무력화할 수 있다.
- 해시가 맞고 공개 `main`이 기준 commit과 같은지 확인한다.
- diff를 검사해 `apps/web/src/content/` 아래의 이번 발행 대상과 `manifest.json`만 바뀌었을 때 커밋한다. 심볼릭 링크, 실행 파일, 허용하지 않은 확장자는 거부한다.
- 기준 commit이 달라졌으면 반영하지 않고 검증부터 다시 한다. 최대 3회 시도한다.

#### 공통 규칙

- 동시에 여러 발행이 들어와도 순서대로 처리한다. GitHub Actions의 `concurrency`에 `queue: max`를 사용한다. 기본값은 대기 중인 이전 실행을 취소하므로 주의한다.
- `publish`는 해당 revision의 `status`가 `published`일 때만, `unpublish`는 `archived` 또는 `draft`일 때만 허용한다.
- 글이 쓰는 분류가 아직 공개되지 않았으면 분류도 함께 반영한다. 이때 추가된 분류 파일도 발행 대상에 포함해 diff를 검사한다.
- 입력값은 셸 명령에 직접 끼워 넣지 않고 환경변수로 전달해 schema로 검사한다.

### 9.3 되돌림 방지

즉시 발행, 재시도, 예약 발행, 비공개 전환에 모두 적용한다.

1. 요청한 revision은 비공개 `main`에 포함되어야 한다.
2. 대상별로 manifest의 `sourceRevision`과 비교해 같거나 더 새로운 revision만 허용한다. `withdrawn` 항목도 비교한다.
3. 최신 비공개 `main`에서 대상의 `status`가 요청과 맞아야 한다. 보관한 글의 옛 발행을 재시도해도 공개되지 않는다.
4. 하나라도 맞지 않으면 전체 요청을 반영하지 않고 이유를 표시한다.

옛 버전을 강제로 발행하는 기능은 만들지 않는다. 예전 내용으로 돌아가려면 그 내용을 새 커밋으로 복원한 뒤 일반 발행한다.

### 9.4 발행 상태와 실제 공개 확인

공개 저장소에 커밋됐다고 방문자에게 보이는 것은 아니다. Pages 배포가 실패하면 저장소는 새 내용이고 사이트는 이전 내용이다.

| 화면 표시 | 판단 기준 |
|---|---|
| 임시저장됨 | SQLite 저장 완료 응답 |
| 원본 저장됨 | 비공개 Git commit 확인 |
| 공개 저장소 반영됨 | 공개 Git commit 확인 |
| 배포 중 | Pages 배포 실행 중 |
| 발행 완료 | 배포 성공 + 사이트의 `release.json`과 대상 페이지 확인 |
| 배포 실패 | 이전 사이트 유지. 배포만 재시도 |

배포할 때마다 사이트 루트에 `release.json`을 만든다.

```json
{ "schemaVersion": 1, "commit": "<공개 저장소 commit SHA>" }
```

- 공개된 commit이 이번 발행 commit과 같거나 그 이후이면 배포된 것으로 본다.
- 발행은 대상 페이지가 열리는지, 비공개 전환은 대상 페이지가 404인지도 확인한다.
- 캐시 때문에 이전 파일이 보일 수 있으므로 최대 15분간 다시 확인한다. 그 뒤에도 다르면 '공개 확인 필요'로 표시하고 성공이나 배포 실패로 단정하지 않는다.
- `release.json`에는 비공개 저장소 정보나 미발행 콘텐츠 정보를 넣지 않는다.

### 9.5 관리자의 작업 추적

1. 작업을 DB에 `queued`로 저장한 뒤 workflow를 호출한다.
2. 30초 간격으로 GitHub를 조회한다. 외부에 열린 주소가 없으므로 웹훅을 쓰지 않는다.
3. 9.4의 기준으로 실제 공개를 확인한 뒤에만 `succeeded`로 바꾼다.
4. 서버가 중간에 꺼졌으면 재시작 후 `job_id`로 기존 실행을 먼저 찾는다. 없을 때만 다시 호출한다.

### 9.6 예약 발행

예약 정보는 비공개 Git에 저장하고 GitHub Actions만 실행한다. 개인 서버는 예약 파일을 만들고 지우기만 하므로 꺼져 있어도 발행되고, 실행 주체가 둘이 되어 중복되는 일도 없다.

```json
{
  "id": "<UUID>",
  "targets": [{"type": "post", "id": "20270105-pages-publish", "action": "publish"}],
  "revision": "<비공개 저장소 commit SHA>",
  "publishAt": "2027-01-10T00:00:00Z"
}
```

1. `schedule.yml`이 1시간마다(매시 17분) 실행되어 시간이 지난 예약을 찾는다. 수동 실행도 지원한다.
2. 실행 직전에 최신 `main`을 다시 읽어 취소 여부를 확인하고, 즉시 발행과 같은 절차와 대기열을 사용한다.
3. 성공하면 예약 파일을 삭제한다. 실패하면 파일을 남겨 다음 실행에서 다시 시도한다.
4. 예정 시각에서 24시간이 지난 예약은 실행하지 않고 '확인 필요'로 남긴다.

되돌림 방지: 9.3을 그대로 적용한다. 예약 후 더 새로운 버전을 발행했거나 보관했다면 실행하지 않고 '확인 필요'로 둔다.

한계: GitHub의 예약 실행은 늦어지거나 누락될 수 있어 정시 발행을 보장하지 않는다. 이미 시작된 발행은 취소할 수 없다.

사용량: 한 번에 1분으로 계산하면 1시간 주기는 월 약 720분, 30분 주기는 약 1,440분, 15분 주기는 약 2,880분이다. GitHub Free는 비공개 저장소에 월 12달러 상당의 사용량을 제공하며, 표준 Linux 실행 환경으로 환산하면 약 2,000분이다. 이 안에서 다른 작업도 해야 하므로 1시간으로 시작하고 실제 사용량을 본 뒤 조정한다. 예약 기능을 도입하기 전에는 `schedule.yml`을 켜지 않는다.

### 9.7 삭제의 한계

비공개로 전환해도 공개 저장소의 과거 Git 이력, 검색엔진 캐시, 다른 사람이 받은 사본은 남을 수 있다. 민감한 정보가 공개됐다면 비밀값을 먼저 폐기하고 이력 정리를 별도로 진행한다.

## 10. 관리자 데이터

| 테이블 | 주요 필드 |
|---|---|
| `drafts` | content_type, content_id, body, frontmatter_json, base_revision, version, updated_at |
| `uploads` | id, content_id, file_name, sha256, width, height, committed_at |
| `jobs` | id, kind, targets_json, revision, status, stage, attempts, run_id, public_commit, error_code, created_at, updated_at |
| `ai_suggestions` | id, content_id, kind, model, output, created_at, expires_at [4단계] |
| `sessions` | token_hash, github_user_id, csrf_hash, expires_at |
| `oauth_states` | state_hash, verifier, expires_at |
| `audit_events` | id, actor_id, action, target, revision, result, created_at |

`jobs`는 GitHub Actions 상태의 조회용 사본이다. 서로 다르면 GitHub, 공개 manifest, `release.json`을 기준으로 고친다. 예약은 비공개 Git이 기준이므로 테이블을 두지 않는다. 2-7 분류 묶음은 기존 jobs 테이블의 별도 kind(taxonomy-publication)에 저장한다. 2-6 이미지로 롤백하면 이전 이미지의 게시글 작업 조회에 섞이지 않고, 2-7 복구 후 재조회한다. 발행 진행 중 롤백은 피한다.

분류 변경은 하나의 비공개 Git head를 읽어 영향받는 글/프로젝트를 미리 표시하고, 승인된 미리보기 해시와 최신 head가 일치해야 적용한다. 사용 중 삭제/병합은 대체 ID를 요구하며, 태그 중복은 제거한다. 관련 미저장/충돌 편집본이나 다른 발행 작업이 있으면 차단한다. 분류 파일과 영향받는 원본을 Git 단일 조건부 커밋으로 반영하고 발행 의도(published) 원본만 기존 publish.yml의 대상에 함께 넣는다. 공개 내용 전체를 승인해야 하며, draft/archived 원본은 변경하되 발행하지 않는다.

대시보드는 배포 release와 manifest, Git/SQLite 편집 상태를 구분하여 집계한다. 로컬 백업 상태는 기존 암호화 백업 디렉터리를 읽기 전용 마운트하여 상태 JSON만 읽고 키는 마운트하지 않는다. 외부 백업 여부나 자동 실행을 이 값으로 판단하지 않는다.

### 저장 위치 기준

| 데이터 | 기준 위치 |
|---|---|
| 작성 중인 글, 자동저장 | SQLite |
| Git 저장 전 이미지 | 서버 볼륨 |
| 저장한 글·이미지, 변경 이력, 예약 | 비공개 Git |
| 공개 저장소에 반영된 글·이미지 | 공개 Git |
| 방문자에게 실제로 보이는 버전 | 배포된 사이트의 `release.json` |
| 발행 작업 상태 | GitHub Actions |
| 세션, 감사 기록, AI 생성 결과 | SQLite |

Git 저장 실패: 커밋이 확인되기 전에는 저장 완료로 표시하지 않는다. 실패하면 SQLite 편집본과 이미지를 그대로 두고 재시도할 수 있게 한다. 응답을 받지 못했다면 GitHub의 최신 commit을 확인한 뒤 재시도해 중복 커밋을 막는다.

### 저장 충돌 방지

- 자동저장은 `version`이 일치할 때만 갱신한다. 탭 두 개에서 편집하면 나중 탭에 충돌을 표시한다.
- Git 저장은 `base_revision` 이후 해당 콘텐츠가 바뀌지 않았을 때만 진행한다. 바뀌었으면 409와 함께 차이를 보여준다.

## 11. 관리자 API

| Method + Path | 기능 |
|---|---|
| `GET /auth/login`, `GET /auth/callback`, `POST /auth/logout` | 로그인·로그아웃 |
| `GET /api/session` | 세션 확인 |
| `GET /api/content/:type` | 목록 |
| `POST /api/content/:type` | 생성 |
| `GET /api/content/:type/:id` | 원본, 편집본, 공개 상태 |
| `PUT /api/content/:type/:id/draft` | 자동저장(`version` 필수) |
| `POST /api/content/:type/:id/commit` | 비공개 Git 저장(`baseRevision` 필수) |
| `POST /api/content/:type/:id/preview` | 미리보기 |
| `GET /api/content/:type/:id/history` | 이력 [4단계] |
| `POST /api/content/:type/:id/restore` | 특정 revision을 초안으로 복원 [4단계] |
| `POST /api/uploads`, `DELETE /api/uploads/:id` | 이미지 |
| `GET /api/dashboard` | 콘텐츠·실제 배포·작업·최근 활동·로컬 백업 요약 |
| `GET /api/taxonomy`, `POST /api/taxonomy/changes/preview`, `POST /api/taxonomy/changes` | 분류 조회, 변경 미리보기·확인 후 적용 및 발행 |
| `POST /api/publications` | 즉시 발행·비공개 전환. 모든 콘텐츠 유형 공통 |
| `GET·POST /api/schedules`, `DELETE /api/schedules/:id` | 예약 조회·등록·취소. 비공개 Git에 반영 [4단계] |
| `GET /api/jobs`, `GET /api/jobs/:id` | 작업 상태 |
| `POST /api/jobs/:id/cancel`, `POST /api/jobs/:id/retry` | 취소·재시도 |
| `POST /api/ai/suggestions` | AI 제안, 스트리밍 [4단계] |
| `GET /api/analytics/summary` | 통계 요약 [4단계] |
| `GET /api/health` | 구성 요소 상태 |

`:type`은 `posts`, `projects`, `pages`, `settings`만 허용한다. 오류 응답은 `code`, `message`, `requestId`로 통일한다. 발행 요청은 중복 방지 키를 받고 `202`와 작업 ID를 반환한다.

## 12. 미리보기와 이미지

- 미리보기와 공개 사이트가 같은 Markdown 설정과 스타일을 `packages/shared`에서 가져온다. 최종 결과는 발행 전 전체 빌드로 확인한다.
- 이미지는 서버에서 `sharp`로 실제 형식 확인, 회전 보정, 위치정보 제거, WebP 변환을 한다. 화면 크기별 이미지는 Astro 빌드가 만든다.
- SVG 업로드는 스크립트 위험이 있어 받지 않는다.

## 13. AI 작성 보조

- API 안에 `suggest(kind, input)` 형태의 공통 인터페이스를 두고 첫 구현은 Ollama만 만든다.
- 종류: 개요, 초안, 제목, 요약, 태그, 문체
- 응답은 schema로 검사하고, 원문을 바꾸지 않고 제안으로만 보여준다.
- 생성 결과는 SQLite에 30일 보관한 뒤 삭제하고, 원하면 바로 지울 수 있다. 로그에는 본문을 남기지 않는다.
- 태그는 기존 태그 목록에서만 고르게 하고 새 태그는 별도로 제안한다.
- 본문 안의 지시문은 데이터로 취급한다. 모델에는 파일, GitHub, 발행 기능을 주지 않는다.
- 제한: 동시 1건, 최대 5분, 사용자 취소 가능

## 14. 관리자 데모

- `apps/admin/demo/`의 전용 HTML·React 진입점을 독립 Vite 빌드로 만든다. Astro의 빌드 완료 훅이 공개 사이트 산출물의 `/admin-demo/`에 추가하므로 기존 Pages 배포와 공개 콘텐츠 빌드 검증에서 함께 검사한다. 운영 관리자 진입점·API·로그인 코드를 가져오지 않는다.
- 실제 네트워크 API 대신 순수 상태 reducer와 브라우저 메모리의 합성 글 2건을 사용한다. 새로고침 및 명시적 초기화로 모두 사라진다. Git·SQLite·로컬 저장소를 쓰지 않는다.
- 데모 빌드에 허용된 모듈은 demo 디렉터리 및 React 런타임 의존성뿐이다. 별도 HTML의 CSP는 `connect-src 'none'`, `form-action 'none'`, 같은 출처의 JS·CSS만 허용한다. 외부 API/인증 경로·실제 주소·대표 비밀값 패턴과 asset 경로를 CI에서 검사한다.
- 모든 화면에 DEMO를 표시하고 `noindex, nofollow`, sitemap·검색 자료·RSS·GA4 제외를 적용한다. About에 공개 데모 링크를 제공하며 운영 관리자 주소는 연결하지 않는다.
- 임시저장과 Git 저장, 고정 revision의 모의 발행·공개 확인, 기존 공개본 유지 및 비공개 전환을 재현한다. 미리보기는 HTML·외부 링크/이미지 실행 없이 텍스트로 처리하는 제한된 Markdown 렌더러다. 실제 서비스는 변경되지 않는다.

## 15. 보안 헤더의 한계

GitHub Pages에서는 응답 헤더를 직접 설정할 수 없다. 공개 사이트는 `<meta>` 태그로 가능한 CSP만 적용하고, 화면 삽입 차단(`frame-ancestors`) 등은 지원되지 않음을 받아들인다. 관리자는 직접 운영하므로 CSP, HSTS, `frame-ancestors 'none'`, `no-store`를 모두 적용한다.

## 16. 백업과 복구

| 대상 | 방법 | 주기 | 보관 |
|---|---|---|---|
| SQLite | 온라인 백업 기능으로 복사 후 암호화 | 매일 | 일 7개, 주 4개 |
| 업로드 이미지 | 변경분 암호화 백업 | 매일 | 위와 같음 |
| 비공개 저장소 | 다른 장비에 mirror | 매주 | 최신 |
| Docker·관리자 설정 | 암호화 백업 | 매일 | 위와 같음 |
| 비밀값 | 비밀번호 관리자에 별도 보관 | 변경 시 | 최신 |

- 실행 중인 SQLite 파일을 단순 복사하지 않는다. Backup API 또는 `VACUUM INTO`를 사용한다.
- DB를 먼저, 업로드 이미지를 나중에 백업하고 하나의 백업 묶음으로 기록한다. 이미지는 덮어쓰지 않고 새 이름으로 저장하며, 삭제한 이미지도 백업 보관 기간이 지난 뒤 지운다. 그래야 DB에 기록된 이미지가 묶음에서 빠지지 않는다.
- 백업이 끝나면 DB가 참조하는 이미지가 모두 있는지 해시로 확인한다.
- 백업은 개인 서버 디스크 밖에 최소 1부 둔다. 복호화 키를 서버에만 두지 않는다.
- 같은 묶음의 DB와 이미지를 새 디렉터리에 복원해 로그인, 초안 열기, 이미지 표시까지 확인하는 시험을 분기마다 한다.
- 디스크와 GPU 온도, 여유 공간, 마지막 백업 시각을 점검한다. 갑작스러운 정전에 대비해 UPS를 권장한다.

## 17. 확인한 근거

- GitHub Pages 도메인: https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site
- 도메인 소유 확인: https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages
- Actions 대기열: https://github.blog/changelog/2026-05-07-github-actions-concurrency-groups-now-allow-larger-queues
- Actions 예약 실행: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule
- Actions 무료 사용량: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- self-hosted runner 주의: https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners
- Cloudflare Tunnel: https://developers.cloudflare.com/tunnel/setup
- Access 토큰 검사: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- Cloudflare 응답 제한: https://developers.cloudflare.com/fundamentals/reference/connection-limits/
- Ollama 설정: https://docs.ollama.com/faq
- Ollama 인증: https://docs.ollama.com/api/authentication
- SQLite 백업: https://www.sqlite.org/backup.html
- Google AI 검색 안내: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
- OpenAI 크롤러: https://developers.openai.com/api/docs/bots
- Bing AI Performance: https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview
- Pagefind 언어 지원: https://pagefind.app/docs/multilingual/
- Astro 이미지: https://docs.astro.build/en/guides/images/

한도와 요금은 구현 시점에 다시 확인한다.
