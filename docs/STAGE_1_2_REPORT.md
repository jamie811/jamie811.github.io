# 1-2 발행 권한 시험 — 진행 중 (2026-12-29)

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

## 남은 검증 (1-2 완료 조건)
- [ ] 공개 main PR 보호 ruleset 및 발행 App의 직접 반영 예외 설정·확인. App은 이 ruleset 전체를 우회할 수 있으므로 코드에서 고정 경로/diff 검사, force push/deletion 방어는 별도 비우회 규칙을 사용한다.
- [ ] GitHub App 설치 범위 및 Secrets 이름/권한이 실제 초회 App 토큰 발급에서 정상 동작 확인.
- [ ] 수동 publish로 허용된 시험 파일만 커밋되는지 확인, 최초 실제 Pages release.json SHA 확인, 반복 실행 변경 없음 확인.
- 공개 main으로 직접 반영하거나 Secrets를 사용하는 실제 시험은 아직 실행하지 않았다. 위 시험 결과를 기록하기 전까지 1-2를 완료로 표시하지 않는다.
