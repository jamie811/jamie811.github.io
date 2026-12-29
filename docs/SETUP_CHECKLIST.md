# 초기 설정 및 개발 인수인계

- 버전: v2.3 / 2026-12-29
- 비밀번호, 토큰, SSH 키, 공인 IP를 이 문서에 적지 않는다.

## 완료

- [x] 블로그명: 해 뜰 때까지
- [x] 공개 저장소 `jamie811/jamie811.github.io` 생성
- [x] 비공개 저장소 `jamie811/tech-blog-content` 생성
- [x] Pages 배포 소스를 GitHub Actions로 설정
- [x] 관리자 운영 위치를 집 서버로 결정
- [x] AI 실행 방식을 로컬 Ollama로 결정

## 사용자가 직접 할 일

### 도메인

- [ ] 이름 결정, 첫해 가격과 갱신 가격 확인
- [ ] 구입 후 자동 갱신과 등록자 정보 보호 설정
- [ ] 등록 업체 계정에 2단계 인증 설정
- [ ] Cloudflare에 도메인 추가, 네임서버 변경
- [ ] GitHub 계정 설정에서 Pages용 도메인 소유 확인(TXT 레코드 유지)
- [ ] 공개 저장소의 Pages 설정에 도메인을 **먼저** 입력한 뒤 DNS 레코드 추가
- [ ] HTTPS 강제 사용 확인

블로그용 DNS 레코드는 Cloudflare 프록시를 끈 'DNS only'로 시작한다. GitHub 인증서 발급과 충돌할 여지를 줄이기 위해서다. `admin` 주소는 Tunnel이 자동으로 만든다.

### GitHub

- [x] 발행 App 생성: 공개 저장소에만 설치, Contents 읽기·쓰기
- [x] 발행 App의 ID와 개인키를 비공개 저장소 Actions Secrets에 저장
- [ ] 관리자 App 생성(2단계): 비공개 저장소에만 설치, Contents·Actions 읽기·쓰기
- [x] GitHub 계정 2단계 인증 확인

### 집 서버

- [ ] OS 이름·버전, 남은 디스크 용량, SSD 여부 기록
- [ ] 보안 업데이트 자동 적용
- [ ] SSH 비밀번호 로그인 차단, 키 로그인만 허용
- [ ] 공유기 포트 포워딩과 DMZ가 꺼져 있는지 확인
- [ ] 방화벽 기본 수신 차단. Docker가 연 포트는 방화벽 규칙을 우회할 수 있으므로 포트 공개 여부를 따로 확인
- [ ] Docker Engine과 Compose 설치
- [ ] NVIDIA 드라이버와 NVIDIA Container Toolkit 설치
- [ ] Tailscale 설치와 SSH 접속 확인
- [ ] 정전 후 자동 켜짐(BIOS) 설정
- [ ] `secrets/` 디렉터리 700, 안의 파일 600으로 설정
- [ ] 백업 저장 위치 결정

### Ollama

- [ ] `/srv/ai` 구성, `ai-blog`와 `ai-other` 네트워크를 따로 생성
- [ ] 클라우드 기능 끄기, 시작 로그에서 확인
- [ ] 외부 공개 서비스를 연결하기 전에 생성 API만 허용하는 내부 프록시 준비
- [ ] 11434 포트가 외부와 집 내부망에 열려 있지 않은지 확인
- [ ] 두 프로젝트가 함께 쓸 모델 후보 정리

### Cloudflare (2단계)

- [ ] Zero Trust 무료 플랜 활성화
- [ ] 관리자 전용 Tunnel 생성(다른 서비스와 공유 금지), 토큰을 서버의 `secrets/`에 저장
- [ ] `admin.<domain>`에 Access 적용, 본인 이메일만 허용
- [ ] 로그인하지 않은 브라우저에서 접근 차단 확인

## 개발 에이전트가 할 일

### 시작 전

- [x] v2.2 `docs/`의 5개 기준 문서와 `AGENTS.md` 읽기
- [x] `AGENTS.md`, `README.md`, `.gitignore`를 v2.3에 맞게 수정
- [x] 비공개 저장소 README를 새 구조에 맞게 수정

### 1단계

- [x] Node.js와 프레임워크 버전 확인·고정
- [x] npm workspaces, Astro+React+TypeScript+Tailwind 초기화
- [x] 로컬 lint, typecheck, build 및 smoke test 통과
- [x] CI/Pages 테스트 배포 워크플로 구성
- [x] GitHub PR CI 통과, main Pages 배포 및 공개 버전 확인([검증 기록](STAGE_1_1_REPORT.md))
- [x] 발행 시험 워크플로 작성·PR 검증(승인 시험 파일만 사용, 로컬 검사 8/8) ([검증 기록](STAGE_1_2_REPORT.md))
- [x] 발행 권한 시험 후 결과 기록: 검증 작업에 쓰기 토큰이 없고, 반영 작업이 허용 경로만 바꾸는지 포함
- [x] 비공개 저장소 구조 변경: `media/`, `archive/` 제거, `templates/` 추가(`schedules/`는 4단계)
- [x] 발행 workflow와 검사 도구 작성([검증 기록](STAGE_1_7_REPORT.md))
- [ ] 이후 작업은 `DEVELOPMENT_PLAN.md` 1단계 순서대로 진행

## 첫 공개 전 최종 점검

- [ ] 모든 메뉴와 링크가 개인 도메인에서 동작
- [ ] 카카오톡 등에서 공유 미리보기 표시
- [ ] 초안과 비공개 정보 유출 검사 통과
- [ ] `release.json`의 commit이 최신 발행과 일치
- [ ] 회사 관련 내용의 공개 가능 여부 확인과 익명화
- [ ] 개인정보 안내와 동의 처리를 마쳤다면 GA4 수집 켜기
- [ ] 샘플 콘텐츠(`sample-*`)와 manifest 기록 삭제, 소개 페이지를 실제 내용으로 교체
- [ ] 사이트 전체 `noindex` 해제(데모는 유지)
- [ ] `robots.txt`가 정한 크롤러 정책과 일치
- [ ] 글 1편 이상을 구조화 데이터 검사 도구로 확인
- [ ] 구글 서치콘솔, 네이버 서치어드바이저, Bing 웹마스터 도구 등록
- [ ] 서치콘솔의 생성형 AI 검색 노출 설정 확인
