# 2-5 이미지 업로드 및 미리보기 개발·검증 기록

2026-12-31 (KST). PR #29 병합 이후 2-5(ADM-07, ADM-08) 범위. 개발 단계에서는 운영 서버와 공개 콘텐츠를 수정하지 않았다. PR #30 병합 이후 운영자 배포 및 검증을 완료했다.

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
- Docker smoke에 Sharp 실제 실행, 이미지 생성·암호화 백업·복원 검증을 추가했다. 로컬 환경에서 Docker/실제 브라우저 검증은 하지 못했다. CI와 운영 결과는 아래에 별도로 기록한다.

## 운영 검증 순서
1. PR 체크 및 main GHCR digest 확인. 기존 배포 방식 유지. 운영 관리자 배포 디렉터리에서 `sudo bash deploy.sh status` 확인 후 검증된 digest로 `sudo bash deploy.sh deploy 'ghcr.io/jamie811/techlog-admin@sha256:...'` 실행. health stage 2-5 및 기존 컨테이너 정상 확인.
2. 기존 테스트 초안 또는 합성 초안에서 JPG/PNG/WebP 업로드, 이미지 안내·alt·본문·표지·OG 삽입, 새 탭/새로고침, PC/모바일 미리보기, SVG·잘못된 형식/크기 거부 확인.
3. Git 저장 후 비공개 저장소에 같은 콘텐츠 디렉터리의 index.md와 이미지가 같은 커밋에 있는지, draft 상태와 공개 사이트 미반영 확인.
4. 합성 이미지와 초안의 암호화 백업·별도 경로 복원, 내용 및 파일 해시 일치 확인. 운영 DB 덮어쓰기 금지.
5. 필요 시 기존 deploy.sh rollback 절차를 사용한다. 실제 초안 운용 전 외부 백업, 키 보관 및 복원 시험 필요.

## CI와 운영 검증 결과 (2026-12-31 KST)

- [x] PR #30 [CI](https://github.com/jamie811/jamie811.github.io/actions/runs/52919203450) 및 [Admin image](https://github.com/jamie811/jamie811.github.io/actions/runs/52919203497) 성공. 실제 Docker 빌드, 인증·격리 및 이미지가 포함된 암호화 백업·별도 복원 smoke 통과.
- [x] PR #30 병합 커밋 cd4b48ae: [CI](https://github.com/jamie811/jamie811.github.io/actions/runs/52919616728), [Admin image](https://github.com/jamie811/jamie811.github.io/actions/runs/52919616650), [Pages](https://github.com/jamie811/jamie811.github.io/actions/runs/52919616674) 성공. GHCR 게시 digest `sha256:f538e2279ebdd159c03408df8abc5a599a5d16dcd94ae163519665dc58dc3c3a`와 운영 Active 일치, API Healthy(운영자 출력).
- [x] 합성 초안 이미지 업로드·본문 삽입, 표지/OG 지정, PC/모바일 미리보기, 새로고침 후 유지 및 참조 여부에 따른 제거 동작 확인(운영자 완료 보고). 별도 스크린샷 및 실제 모바일 기기·키보드·테마 조합의 독립 검증은 미실시.
- [x] 비공개 Git의 실제 커밋 파일 목록에서 Markdown과 WebP가 같은 커밋에 포함되었고 실제 WebP 헤더와 파일 존재를 확인. 이어 표지 및 OG 설정이 원본에 반영되고 draft가 유지된 것을 확인. 정상 공개 게시글 경로와 대조하여 공개 저장소에 테스트 글 및 이미지가 없음을 확인. 실제 발행 없음.
- [x] 운영자 제공 복원 결과: `PASS: Git 미저장 초안 복원`, `PASS: 표지 및 OG 설정 복원`, `PASS: 이미지 파일 및 SHA-256 일치`. 비공개 Git 최신 원본에는 해당 백업 전용 문구가 없는 것을 별도 확인했으므로 SQLite 임시저장 전용 내용의 단독 복원도 확인했다. 복원은 별도 디렉터리, 운영 데이터 덮어쓰기 없음.
- [ ] 실제 모바일 기기·키보드·테마 및 공개 Astro 렌더링 대조, 위조·대용량 입력의 운영 브라우저 개별 재현(자동화 시험 통과). 미리보기의 제한 및 이미지 물리 정리 정책은 기존대로 추적한다.
- [ ] 외부 백업 위치 확정 및 키 별도 보관, 외부 복원 시험 및 자동 백업 활성화. 실제 콘텐츠 지속 운용 전 완료 필요.

핵심 운영 검증을 완료했다. 2-6 발행·작업 추적·비공개 전환은 다음 단계이며 이 PR에서는 구현하지 않는다.
