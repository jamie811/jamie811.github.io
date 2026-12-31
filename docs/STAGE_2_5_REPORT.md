# 2-5 이미지 업로드 및 미리보기 개발·검증 기록

2026-12-31 (KST). PR #29 병합 이후 2-5(ADM-07, ADM-08) 범위. 운영 서버와 공개 콘텐츠는 수정하지 않았다.

## 구현
- 인증된 관리자만 업로드·목록·조회·삭제 요청 가능. 변경 요청에는 기존 CSRF 방어 적용. 실제 JPG/PNG/WebP 검사, 입력 10 MiB 이하, 최대 40MP, 단일 프레임, EXIF 회전 보정 및 메타데이터 제거. 최대 너비 1920px·높이 4096px, WebP 품질 80, 결과 2 MiB 이하. Sharp 고정 버전 재사용.
- 한 번에 이미지 변환 1건, 콘텐츠당 이미지 20개, 로컬 관리 이미지 2,000개, Git 저장 시 선택한 로컬 이미지 합계 6 MiB 이하. UUID 이름, 파일 해시/동기화와 SQLite 메타데이터로 불변 파일 관리.
- 본문(대체 텍스트 필수), 표지 및 OG 이미지 참조를 지원한다. 현재 사용하지 않는 미커밋 이미지의 목록 삭제만 제공한다. 백업 스냅샷 경합을 막기 위해 파일 바이트는 보존한다. 물리적 정리 정책은 추후 마련한다.
- 참고한 이미지와 Markdown을 같은 Git 커밋에서 저장하며 기존 파일을 덮어쓰지 않는다. 원본의 예상 버전 및 Git HEAD 검사, 저장 후 확인을 유지한다. 기존 원격 이미지 읽기도 지원한다. 공개 발행은 하지 않는다.
- Astro와 동일한 Satteri Markdown 설정(GFM, smart punctuation), 공개 본문 CSS 공유. 안전한 React AST 렌더링으로 HTML 실행·외부 이미지 로딩 차단, PC/모바일 폭 전환. 최종 Astro 빌드 자체는 아니며 코드 하이라이트/복사 버튼, 각주, 네비게이션·푸터·관련 글, 실제 발행 날짜·이미지 responsive 변환 등은 완전히 일치하지 않는다.

## 자동화 검증
- `npm run check`: lint, typecheck, 공개 Astro 및 관리자/API build, 자동 시험 135건(35 API, 20 web, 45 publisher, 17 shared, 18 공개 산출물), 실패 0.
- `python3 deploy/test_deploy.py`: 8건 성공. `bash -n deploy/ci-smoke.sh`: 성공.
- 합성 데이터 시험: EXIF 제거·회전, 크기 제한, 위조·손상·SVG 거부, 인증/CSRF, 콘텐츠 격리, 파일 해시·변조 차단, 참조 삭제 보호, GFM 표, 원자적 Git 커밋과 재시도, 백업 복원 시 이미지 바이트 일치.
- Docker smoke에 Sharp 실제 실행, 이미지 생성·암호화 백업·복원 검증을 추가했다. 로컬 환경에서 Docker/실제 브라우저 검증은 하지 못했다. CI와 실제 서버 검증은 다음 체크리스트로 관리한다.

## 운영 검증 순서
1. PR 체크 및 main GHCR digest 확인. 기존 배포 방식 유지. 운영 서버 `/home/jay/project/techlog/admin`에서 `sudo bash deploy.sh status` 확인 후 검증된 digest로 `sudo bash deploy.sh deploy 'ghcr.io/jamie811/techlog-admin@sha256:...'` 실행. health stage 2-5 및 기존 컨테이너 정상 확인.
2. 기존 테스트 초안 또는 합성 초안에서 JPG/PNG/WebP 업로드, 이미지 안내·alt·본문·표지·OG 삽입, 새 탭/새로고침, PC/모바일 미리보기, SVG·잘못된 형식/크기 거부 확인.
3. Git 저장 후 비공개 저장소에 같은 콘텐츠 디렉터리의 index.md와 이미지가 같은 커밋에 있는지, draft 상태와 공개 사이트 미반영 확인.
4. 합성 이미지와 초안의 암호화 백업·별도 경로 복원, 내용 및 파일 해시 일치 확인. 운영 DB 덮어쓰기 금지.
5. 필요 시 기존 deploy.sh rollback 절차를 사용한다. 실제 초안 운용 전 외부 백업, 키 보관 및 복원 시험 필요.

2-6 발행·작업 추적·비공개 전환은 구현하지 않았다.
