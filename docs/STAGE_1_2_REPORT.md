# 1-2 발행 권한 시험 — 완료 (2026-12-29)

## 범위
- v2.2의 REL-02, REL-04, REL-10 권한·격리 시험만 진행한다. 실제 콘텐츠 schema, 다중 대상 발행, 예약, 되돌림 방지, 실제 페이지 노출은 후속 단계이다.
- 비공개 저장소의 `test-fixtures/stage-1-2/approved.json`만 허용하며 공개 목표 경로는 `apps/web/src/content/stage-1-2-probe.json`으로 고정한다. 실제 원본/초안/이미지를 사용하지 않는다.
- 시험 데이터는 정식 콘텐츠가 아니므로 후속 1-3에서 정리한다.

## 구현
- [비공개 저장소 PR #1](https://github.com/jamie811/tech-blog-content/pull/1), main 커밋 `de3b31d6773e85bc0565355d7499d650507a728a`.
- 공개 쓰기 토큰 없는 prepare 및 build, 반영 직전 해시·기준 SHA·허용 경로·diff 검사 후에만 App 토큰 발급, 비강제 push, 별도 읽기 전용 Pages 검증.
- build는 공개 저장소의 확인된 main 코드와 승인 시험 artifact만 사용하고 비공개 원본을 checkout하지 않는다.
- 수동 실행에서 main의 publish 모드일 때만 apply 및 verify-live 실행. check-only 기본, 외부 Actions SHA 고정, artifact 1일 보존.

## 완료한 검증
- 로컬 Python 단위 시험 8/8: 정상 1개 파일 stage, 허용하지 않은 경로, 기준 SHA 충돌, 해시 불일치, 추가 artifact 파일, 미승인 fixture, symlink, 중복 반영.
- [비공개 PR Actions](https://github.com/jamie811/tech-blog-content/actions/runs/52444169402) 성공: prepare/build 성공, apply/verify-live는 PR에서 의도적으로 skipped.
- npm lock 기반 설치 및 기존 lint/typecheck/build/smoke 검사 통과.

## 실제 원격 검증 (완료)

- [x] 공개 main 브랜치 보호 설정 확인: [main-integrity](https://github.com/jamie811/jamie811.github.io/settings/rules/30763940)는 활성, default(main) 대상, 삭제 및 강제 푸시 차단, 예외 없음. [main-pr-and-ci](https://github.com/jamie811/jamie811.github.io/settings/rules/30764058)는 활성, default(main) 대상, PR과 GitHub Actions의 `verify` 검사 및 최신 브랜치 요구. 개인 저장소 운영을 위해 별도 리뷰 승인 인원은 0명. 이 규칙에만 `jamie811-blog-publisher` App을 Always allow 예외로 등록했다.
- [x] 설치 설정 화면에서 발행 App의 권한이 코드 read/write, metadata read이고 선택한 저장소가 `jamie811.github.io` 하나뿐임을 확인했다. 비공개 저장소에 등록된 App ID 및 개인키 Secret 이름은 실제 토큰 발급 성공으로 검증했다. 비밀값은 조회·기록하지 않았다.
- [x] 첫 [수동 publish 실행 #2](https://github.com/jamie811/tech-blog-content/actions/runs/52445880967): prepare, build, apply, verify-live 모두 성공. App 토큰 발급과 비강제 직접 push 성공.
- [x] 최초 공개 commit `bff13c2f8a03ec8703deaa9c0a702e88769d4e34`의 [diff](https://github.com/jamie811/jamie811.github.io/commit/bff13c2f8a03ec8703deaa9c0a702e88769d4e34)는 `apps/web/src/content/stage-1-2-probe.json` 하나만 추가했다. 비공개 원본이나 미승인 fixture는 공개 저장소에 복사되지 않았다.
- [x] 해당 커밋의 [공개 CI](https://github.com/jamie811/jamie811.github.io/actions/runs/52446024028), [Pages 배포](https://github.com/jamie811/jamie811.github.io/actions/runs/52446023943) 성공. 공개 `release.json`의 commit 일치를 비공개 verify-live에서도 검증했다.
- [x] [중복 publish 실행 #3](https://github.com/jamie811/tech-blog-content/actions/runs/52446246781): 네 job 모두 성공. 'Already applied; no change', 'No new commit needed.'를 로그로 확인. App 토큰 생성은 skipped, 공개 main SHA 불변 및 실제 Pages 버전 재확인.
- 악의적 강제 푸시·삭제 또는 비허용 콘텐츠 직접 push는 실제 원격에서 시도하지 않았다. 별도 비우회 규칙의 활성 상태와 로컬 거부 시험으로 검증했다.

## 후속 단계
- 1-3에서 이 시험 전용 fixture 및 공개 marker를 안전하게 정리하고 정식 콘텐츠 schema와 샘플을 구성한다.
- 정식 발행의 다중 대상, revision 정합성/되돌림 방지, 이미지/유출 검사 및 대상 페이지 확인은 1-7에서 구현·검증한다.
