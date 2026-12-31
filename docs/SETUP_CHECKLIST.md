# 초기 설정과 점검표

- 버전: v2.3 / 2026-12-29
- 비밀번호, 토큰, SSH 키, 공인 IP를 이 문서에 적지 않는다.

## 완료

- [x] 블로그명: 해 뜰 때까지
- [x] 공개 저장소 `jamie811/jamie811.github.io` 생성
- [x] 비공개 저장소 `jamie811/tech-blog-content` 생성
- [x] Pages 배포 소스를 GitHub Actions로 설정
- [x] 관리자 운영 위치를 개인 서버로 결정
- [x] AI 실행 방식을 로컬 Ollama로 결정

## 계정과 서버 설정

### 도메인

- [x] 이름 결정: `bytawan.com`, 블로그는 `techlog.bytawan.com`
- [ ] 구입 후 자동 갱신과 등록자 정보 보호 설정
- [ ] 등록 업체 계정에 2단계 인증 설정
- [x] Cloudflare에 도메인 추가(Cloudflare에서 구입해 네임서버 변경이 필요 없음)
- [x] GitHub 계정 설정에서 Pages용 도메인 소유 확인(사용자 완료 보고, TXT 레코드 유지)
- [x] 공개 저장소의 Pages 설정에 도메인을 **먼저** 입력한 뒤 DNS 레코드 추가
- [x] HTTPS 강제 사용 확인

블로그용 DNS 레코드는 Cloudflare 프록시를 끈 'DNS only'로 시작한다. GitHub 인증서 발급과 충돌할 여지를 줄이기 위해서다. `admin` 주소는 Tunnel이 자동으로 만든다.

### GitHub

- [x] 발행 App 생성: 공개 저장소에만 설치, Contents 읽기·쓰기
- [x] 발행 App의 ID와 개인키를 비공개 저장소 Actions Secrets에 저장
- [x] 관리자 로그인용 GitHub App 생성: 사용자 OAuth 인증 전용, 저장소 설치 불필요
- [x] 콘텐츠 관리용 GitHub App 생성·설치(운영자 보고): 비공개 저장소의 Contents 읽기·쓰기 및 자동 Metadata 읽기, Actions·Workflows 권한 없음(발행 호출은 2-6)
- [x] GitHub 계정 2단계 인증 확인

### 개인 서버

- [x] OS 이름·버전, 남은 디스크 용량 확인(사용자 제공 출력)
- [x] SSD 여부 확인
- [x] 보안 업데이트 자동 적용
- [x] SSH 비밀번호 로그인 차단, 키 로그인만 허용
- [ ] 네트워크 장비의 포트 포워딩과 DMZ가 꺼져 있는지 확인
- [x] 방화벽 기본 수신 차단. Docker가 연 포트는 방화벽 규칙을 우회할 수 있으므로 포트 공개 여부를 따로 확인
- [x] Docker Engine과 Compose를 공식 apt 패키지로 설치. snap 패키지는 `no-new-privileges`와 충돌하므로 쓰지 않음([기록](STAGE_2_1_REPORT.md#서버에서-겪은-오류))
- [x] NVIDIA 드라이버와 GPU 확인(사용자 제공 출력)
- [x] NVIDIA Container Toolkit 설치·동작 확인
- [x] Tailscale 설치와 SSH 접속 확인
- [ ] 정전 후 자동 켜짐(BIOS) 설정
- [ ] `secrets/` 디렉터리 700, 안의 파일 600으로 설정
- [x] 로컬 백업 및 별도 복원 시험 위치 구성(운영자 확인)
- [ ] 외부 백업 저장 위치 결정

### Ollama

- [ ] `/srv/ai` 구성, `ai-blog`와 `ai-other` 네트워크를 따로 생성
- [ ] 클라우드 기능 끄기, 시작 로그에서 확인
- [ ] 외부 공개 서비스를 연결하기 전에 생성 API만 허용하는 내부 프록시 준비
- [x] 현재 Ollama Docker 포트가 루프백에만 게시됨을 확인(사용자 제공 출력)
- [ ] Ollama 외부 및 서비스 간 실제 접근 차단 시험
- [ ] 두 프로젝트가 함께 쓸 모델 후보 정리

### Cloudflare (2단계)

- [x] Zero Trust 무료 플랜 활성화(운영자 보고)
- [x] 관리자 전용 Tunnel 생성(다른 서비스와 공유 금지), 토큰을 서버의 `secrets/`에 저장
- [x] 관리자 주소에 Access 적용, 본인 이메일만 허용(운영자 설정 보고)
- [x] 로그인하지 않은 브라우저에서 Access 인증 요구 확인(운영자 보고)

## 개발 작업

### 1단계: 공개 블로그

- [x] Node.js와 프레임워크 버전 확인·고정
- [x] npm workspaces, Astro+React+TypeScript+Tailwind 초기화
- [x] 로컬 lint, typecheck, build 및 smoke test 통과
- [x] CI/Pages 테스트 배포 워크플로 구성
- [x] GitHub PR CI 통과, main Pages 배포 및 공개 버전 확인([검증 기록](STAGE_1_1_REPORT.md))
- [x] 발행 권한 시험([검증 기록](STAGE_1_2_REPORT.md))
- [x] 비공개 저장소 구조 변경: `media/`, `archive/` 제거, `templates/` 추가(`schedules/`는 4단계)
- [x] 발행 workflow와 검사 도구 작성([검증 기록](STAGE_1_7_REPORT.md))
- [x] 실제 발행 확인과 첫 공개([개발 계획](DEVELOPMENT_PLAN.md))

### 2-1: 관리자 실행 환경

- [x] React/TypeScript/Tailwind/Vite 및 Hono 초기 환경, 버전 고정
- [x] 관리자 전용 내부 네트워크·볼륨, 비root, 자원 한도, 외부 포트 미게시 구성
- [x] Dockerfile, GHCR 빌드·게시 워크플로, 배포와 롤백 스크립트 작성
- [x] 로컬 lint/typecheck/build/테스트 및 HTTP 상태 확인, 배포 모의 시험
- [x] GitHub PR CI, Docker 실제 빌드/격리 시험 통과
- [x] main GHCR 이미지 digest 확인
- [x] 기존 서비스·네트워크·볼륨·포트·접근 권한 실제 점검
- [x] 관리자 첫 배포, health 확인, 이전 digest 복구 시험
- [x] 보안 점검 잔여 항목 확인(운영 영향 변경은 별도 승인)

[2-1 검증 기록](STAGE_2_1_REPORT.md). 초기 인증 없는 이미지를 외부에 제공하지 않는다.

### 2-2: 관리자 인증

- [x] Access JWT 서명·발급자·대상·만료와 운영자 이메일 검증, GitHub OAuth state·PKCE·숫자 ID 검증
- [x] 세션용 SQLite, 보안 쿠키, Origin·CSRF 검증, 로그인·로그아웃 UI
- [x] 자동화 테스트와 CI, Docker 빌드·격리 시험, GHCR 이미지 게시
- [x] 운영 인증 파일 권한 확인, 기존 서비스와 관리자 네트워크 분리
- [x] Tunnel 설정 지속화 및 재생성 후 관리자 접속 확인(운영자 보고)
- [x] 실계정 Access·GitHub 로그인, 로그아웃·재로그인 확인(운영자 보고)
- [x] 운영 이미지 롤백 시 인증 포트 연결 거부 및 최신 이미지 Healthy 복구 확인(운영자 제공 출력)
- [x] 미허용 계정, 토큰 위조·만료, 세션 만료 및 CSRF 자동화 시험
- [ ] 실환경에서 별도 미허용 계정·만료 시간 경과 재현(추가 점검)

[2-2 검증 기록](STAGE_2_2_REPORT.md).

### 2-3: 콘텐츠 데이터 및 백업

- [x] 인증용 DB와 분리한 콘텐츠 DB, migration 및 WAL 구성
- [x] 온라인 스냅샷, 암호화 묶음, 별도 디렉터리 복원, 무결성 확인 및 보관 정책 구현
- [x] 전체 검사·Docker 통합 시험, main CI 및 GHCR 발행
- [x] 운영 신규 이미지 배포, health 버전 및 기존 서비스 정상 실행 확인
- [x] 로컬 백업 키 생성, 백업·복원 실행(운영자 보고), 동일 묶음 ID와 권한 확인(제공 출력)
- [ ] 외부 저장소 확정, 키 별도 안전 보관 및 외부 복원 시험
- [ ] 실제 운영 자동 백업 활성화, 실패 알림 채널 검증

[2-3 검증 기록](STAGE_2_3_REPORT.md). 2-4에서도 실제 콘텐츠 DB의 로컬 백업·복원을 재검증했다. 외부 백업과 운영 자동 백업이 완료되기 전 실제 초안의 지속 운용은 보류한다.

### 2-4: 콘텐츠 편집·임시저장·Git 저장

- [x] 에디터 비교·선정, 글/프로젝트/About 목록·편집 화면, SEO/GEO 입력
- [x] 2초 임시저장 요청, SQLite 버전 CAS, 오류·충돌 처리, 원본 저장 분리 구현
- [x] 공유 콘텐츠 schema, 제한된 Git App 권한, 조건부 커밋 및 응답 유실 재조회 구현
- [x] 로컬 검사 및 합성 데이터 자동화 시험
- [x] GitHub Actions CI, 실제 Docker 회귀 시험, main GHCR 발행 및 Pages 배포
- [x] 별도 콘텐츠 GitHub App 생성·설치, 비밀 파일 구성(운영자 보고), 운영 이미지 Healthy 및 비공개 목록 확인
- [x] 실제 브라우저 글 작성·임시저장, 비공개 Git 저장·draft 유지 및 공개 저장소 미반영 확인
- [x] 다른 탭 충돌·Git 원본 변경 차단 화면 확인, 운영자 기준 변경 후 App 재커밋 확인
- [x] 2-4 운영 DB 백업·별도 복원 및 복원 DB에서 실제 테스트 문구 확인(운영자 출력)
- [ ] 모바일·키보드·낮/밤 테마 및 개별 저장 실패·새로고침·재시작 조작 확인, 양쪽 원본 변경을 모두 반영하는 수동 병합 및 Git에 없는 임시저장 전용 문구 복원 확인

[2-4 검증 기록](STAGE_2_4_REPORT.md). 핵심 운영 검증을 완료했으며 다음 구현은 2-5다. 남은 보완 검증을 추적하고 실제 초안 운용은 외부 백업 준비 후 진행한다.

## 첫 공개 전 최종 점검

- [x] 모든 메뉴와 링크가 개인 도메인에서 동작
- [ ] 카카오톡 등에서 공유 미리보기 표시
- [ ] 초안과 비공개 정보 유출 검사 통과
- [x] `release.json`의 commit이 최신 발행과 일치
- [ ] 회사 관련 내용의 공개 가능 여부 확인과 익명화
- [ ] 개인정보 안내와 동의 처리를 마쳤다면 GA4 수집 켜기
- [x] 샘플 콘텐츠(`sample-*`)와 manifest 기록 삭제. 자동 시험용으로만 `apps/web/test/fixtures/`에 남김
- [x] 소개 페이지를 실제 내용으로 교체
- [x] 사이트 전체 `noindex` 해제(데모는 유지)
- [x] `robots.txt`가 정한 크롤러 정책과 일치
- [ ] 글 1편 이상을 구조화 데이터 검사 도구로 확인
- [ ] 구글 서치콘솔, 네이버 서치어드바이저, Bing 웹마스터 도구 등록
- [ ] 서치콘솔의 생성형 AI 검색 노출 설정 확인
