# 2-6 발행·작업 추적·비공개 전환

2026-12-31 KST. PR #31 병합 이후 2-6(ADM-06, ADM-10, ADM-17) 범위. 기존 공개·비공개 저장소 발행 workflow는 변경하지 않고 재사용했다. 구현 PR에서는 실제 공개 콘텐츠나 운영 서버를 변경하지 않았으며, PR #32 병합 후 승인된 합성 글로 실제 운영 검증을 수행했다.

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
- Docker smoke에서 이미지 백업 복원에 작업 상태·revision 복원 시험을 추가. 실제 Docker CI, 운영자 권한 승인 및 합성 글 공개 발행도 아래와 같이 검증했다.
- 한계: 로컬 실행 환경의 브라우저 및 실제 GitHub App 권한 변경은 미실시. Actions 오류는 안전한 범주 메시지와 실제 로그 링크로 제공. 공개 확인 workflow가 실패했는데 manifest가 변경 없음으로 이전 revision을 유지한 경우 보수적으로 확인 필요를 유지. 공개 저장소 쓰기 권한을 늘리지 않기 위해 Pages 재실행은 수동 GitHub 조작으로 남김. 외부 백업 미설정 상태에서는 합성 데이터만 운용한다.

## 운영 검증 (2026-12-31 KST)

- [PR #32](https://github.com/jamie811/jamie811.github.io/pull/32) 병합 후 main CI, Pages, [관리자 이미지 빌드/게시](https://github.com/jamie811/jamie811.github.io/actions/runs/52968623029) 모두 성공. 검증된 이미지 digest: `sha256:02fb308c630ca1990932a58195ae5afaec22c2a0e0a5d969c9a0958a1fc95e5d`.
- 기존 콘텐츠 App 권한 승인 후 운영 이미지 배포, health·관리자 화면 및 발행 기능 확인(운영자 보고). 기존 인증/공개 발행 App과 Compose 설정은 변경 대상이 아니었다.
- 합성 글 `20261231-publish-test` 최초 발행, Git 저장 후 공개 V1 유지, V2 재발행, 비공개 전환을 확인. 비공개 저장소의 archived 원본 유지 및 공개 manifest withdrawn 상태 확인. 진행 중 발행/보관 버튼 비활성화 화면 확인.
- 아래 공개 CI/Pages 실행 및 대응하는 비공개 발행 workflow의 성공을 GitHub에서 확인했다. 운영자가 실제 공개 페이지 V1/V2 표시와 비공개 전환 후 404, 목록·검색 미표시를 확인했다고 보고했다.

| 시험 | 공개 commit | Pages 실행 | 결과 |
|---|---|---|---|
| 최초 발행 | `ac133712` | [52983735787](https://github.com/jamie811/jamie811.github.io/actions/runs/52983735787) | 성공 |
| 수정 재발행 | `43b1c156` | [52984455255](https://github.com/jamie811/jamie811.github.io/actions/runs/52984455255) | 성공 |
| 비공개 전환 | `6855b5fa` | [52985136398](https://github.com/jamie811/jamie811.github.io/actions/runs/52985136398) | 성공 |

- 운영자 보고: 발행 완료 후 관리자 컨테이너 재시작 및 작업 기록 유지, 암호화 로컬 백업과 별도 복원 성공. 복원 SQLite를 읽기 전용으로 열어 위 3개 발행 작업의 run ID와 succeeded 상태를 대조했다(운영자 완료 보고; 최종 명령 출력 미수집). 운영 DB를 덮어쓰지 않았다.
- 최초 복원 검증 명령의 백업 ID 추출이 상태 파일을 선택해 DB 열기에 실패했다. 확인된 실제 백업 디렉터리 ID를 직접 지정해 복원·검증을 다시 실행했다(운영자 완료 보고). 향후 백업 명령이 출력하는 묶음 ID를 사용하고 상태 파일을 제외한다.

## 완료 범위 및 잔여

- 글 단건의 작성·발행·수정 재발행·보관, 완료 후 재시작·로컬 복원에 대한 핵심 운영 검증 완료. 사용자 보고와 GitHub 직접 확인을 구분했다.
- 발행 진행 중 재시작, 실제 운영 실패·재시도·Pages 재확인, 프로젝트/소개 발행, 기존 이미지 회귀, RSS·sitemap·release.json 및 초안 표식 직접 대조는 추가 점검으로 남긴다. 로컬 및 Docker 자동 시험과 구분하며 실제 운영 장애를 인위적으로 일으키지 않는다.
- 외부 백업 위치·키 별도 보관 및 외부 복원·자동 백업 활성화는 계속 보류한다. 실제 초안 지속 운용 전 완료해야 한다.
- 다음 구현: 2-7 분류·대시보드(ADM-02, 09).

[운영 권한 및 배포 가이드](../deploy/PUBLICATION_DEPLOYMENT.md).
