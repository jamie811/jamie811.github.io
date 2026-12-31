# 2-6 발행·작업 추적·비공개 전환

2026-12-31 KST. PR #31 병합 이후 2-6(ADM-06, ADM-10, ADM-17) 범위. 기존 공개·비공개 저장소 발행 workflow는 변경하지 않고 재사용했다. 이 개발에서는 실제 공개 콘텐츠나 운영 서버를 변경하지 않았다.

## 구현
- 편집본을 Git에 저장한 다음에만 발행 가능; SQLite 편집 버전과 원본 blob SHA 및 현재 Git 내용 비교. 명시적 확인 후 원본 상태만 published/archived로 CAS 변경하고 원본 commit SHA 고정. 작업 UUID·revision을 기존 jobs 테이블에 저장; 기존 DB 스키마 및 의존성 유지.
- 콘텐츠 App의 Contents 전용 토큰과 Actions 전용 토큰을 별도로 발급. 비공개 콘텐츠 저장소의 publish.yml, main만 호출. 공개 쓰기 토큰과 Workflows 권한은 관리자에 제공하지 않음.
- 30초 polling, 동일 대상 진행 중 새 요청 차단, durable dispatch claim, UUID로 기존 실행 조회·재시작 복구. 불확실한 응답에서 자동 중복 호출 금지, 5분 동안 결과를 찾지 못했을 때 명시적 재시도 및 기존 실행 재조회. 최신 원본이 승인한 blob 또는 상태와 다르면 재시도 거부. 호출 전 취소만 제공.
- 작업 목록 및 원본 검사/빌드/반영/공개 확인 단계, 오류 요약·Actions 링크. 실제 공개 확인 workflow 성공 뒤 완료 표시. 사이트 release.json·공개 commit manifest·HTTP 상태를 별도 조회하여 Git 원본 상태와 현재 공개 상태를 구분. 공개 확인 실패는 Pages 재실행 링크 및 정확한 revision의 재확인 제공.
- 글·프로젝트·About 단건 발행; 글·프로젝트의 보관/철회. 필수 About 철회 거부. 기존 여러 대상·분류·설정 수동 workflow 유지. 분류·설정/예약/AI/이력은 후속 범위.

## 자동 검증
- `npm run check`: lint, typecheck, 공개 콘텐츠 검사, 공개·관리자 빌드 및 테스트 144건 모두 통과(API 44, web 20, publisher 45, shared 17, 공개 산출물 18).
- `python3 deploy/test_deploy.py`: 8건 성공, `bash -n deploy/ci-smoke.sh`: 성공.
- 새 시험 9건: 명시적 상태 전환만 허용, 미저장·원본 불일치·권한 오류 시 거부, 중복·불확실 응답·재시작 재조회, 고정 버전/최신 변경 재시도, 공개 확인 실패 및 정확한 revision 재확인, 보관/호출 전 취소/About 거부, Actions 토큰 범위와 요청 형식, 실제 배포 manifest·HTTP 상태 대조, Access·세션·CSRF.
- Docker smoke에서 이미지 백업 복원에 작업 상태·revision 복원 시험을 추가. 실제 Docker CI 및 운영자 권한 승인·실제 UI 및 공개 발행은 별도 검증 필요.
- 한계: 로컬 실행 환경의 브라우저 및 실제 GitHub App 권한 변경은 미실시. Actions 오류는 안전한 범주 메시지와 실제 로그 링크로 제공. 공개 확인 workflow가 실패했는데 manifest가 변경 없음으로 이전 revision을 유지한 경우 보수적으로 확인 필요를 유지. 공개 저장소 쓰기 권한을 늘리지 않기 위해 Pages 재실행은 수동 GitHub 조작으로 남김. 외부 백업 미설정 상태에서는 합성 데이터만 운용한다.

[운영 권한 및 배포 가이드](../deploy/PUBLICATION_DEPLOYMENT.md). 다음 단계는 PR 검증·병합 후 운영 이미지 배포 및 합성 콘텐츠 실제 발행/철회 시험이다.
