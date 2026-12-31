# 2-6 발행 관리 운영 안내

## 권한 변경(운영자)

2-4에서 만든 **비공개 콘텐츠 저장소 전용 GitHub App**만 수정한다. 관리자 로그인 App이나 공개 저장소에 쓰는 발행 App을 변경하지 않는다.

GitHub 영어 메뉴: Settings → Developer settings → GitHub Apps → 해당 콘텐츠 App → Permissions & events → Repository permissions → Actions: Read and write → Save changes. Contents Read and write, Metadata Read-only는 유지하고 Workflows, 계정/조직 권한은 추가하지 않는다. 기존 설치는 비공개 콘텐츠 저장소 하나만 선택되어 있어야 한다.

추가 권한은 기존 설치의 소유자 승인이 필요하다. GitHub 권한 변경 안내 메일 또는 Settings → Applications → Installed GitHub Apps의 해당 App에서 권한 변경 요청을 승인한다. 기존 App ID, Installation ID와 PEM을 그대로 사용한다. 별도 키 생성이나 공개 저장소 설치는 필요하지 않다.

[GitHub App 권한 변경](https://docs.github.com/en/apps/maintaining-github-apps/modifying-a-github-app-registration), [권한 승인](https://docs.github.com/en/apps/using-github-apps/approving-updated-permissions-for-a-github-app), [workflow dispatch API](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event).

Actions 쓰기 권한은 workflow 실행·관리 자체에는 강한 권한이므로 콘텐츠 App의 비밀 키를 기존대로 보호한다. 서비스는 토큰을 분리 요청하고 고정된 비공개 저장소·main·publish.yml만 호출하며 사용자 입력으로 다른 저장소나 workflow를 선택할 수 없다. 발행 검증 및 공개 쓰기 App은 기존 Actions 내부에만 남는다.

## 배포 및 검증

1. 운영 관리자 배포 디렉터리에서 기존 백업/복원 및 Active/Previous 확인. main CI·GHCR 게시 digest를 확인한 뒤 기존 deploy.sh로 배포한다. Compose 설정과 비밀 파일은 변경하지 않는다. /api/health의 stage가 2-6이고 컨테이너가 Healthy인지 확인한다.
2. 관리자 로그인 후 합성 새 글을 만들거나 공개해도 무방한 합성 초안 사용(실제 개인 정보·비공개 내용 사용 금지). 본문과 필수 메타데이터를 작성·Git에 저장한다. 발행 요청 전에 미저장 내용이 있으면 차단되는지 확인한다.
3. 발행 요청의 확인 버튼을 누른다. Git 원본의 status는 먼저 published로 변경되지만 아직 공개되지 않았다. 관리자에서 원본 저장, 대기, 검증/빌드, 반영, 공개 확인 구분과 Actions 링크를 확인한다. 권한 오류가 있으면 권한 승인을 점검한다.
4. workflow가 성공한 뒤 실제 페이지, release.json, 공개 manifest, 공개 글 목록과 초안 유출 여부를 확인한다. 요청 직후 중복 발행 버튼 차단 및 새로고침/서버 재시작 후 기존 run ID 유지(실제 진행 중 재시작은 운영자 승인 후)를 확인한다.
5. 합성 글을 수정·Git 저장하고 공개 페이지에 이전 내용이 유지되는지 확인한 뒤 다시 발행한다. 보관 요청 전 확인하고 archived 원본 유지, 배포 전 아직 공개 중 표시, 최종 대상 URL 404, 목록·검색·RSS·sitemap 갱신을 확인한다. 비공개 전환 후 과거 Git 이력·검색 캐시는 남는다.
6. 실패 job의 Actions 로그와 재시도 동작을 확인한다. 사이트 확인 실패는 공개 저장소 Actions의 Pages 배포 결과를 확인해 필요시 **배포만** 직접 재실행 후 관리자에서 공개 재확인한다. 원본 revision이 다른 경우 자동 성공으로 처리하지 않는다. 실제 사이트 장애를 인위적으로 유발하지 말고 로컬 합성 실패 시험과 실환경 결과를 구분한다.
7. 작업 기록을 포함한 암호화 백업·별도 복원 시험을 한다. 운영 DB는 덮어쓰지 않는다. 외부 백업은 아직 별도 결정 사항이다.

## 의도된 제한

- 관리자에서 한 번에 글/프로젝트/About 하나를 발행한다. About은 필수 페이지여서 비공개 전환 불가. 여러 대상·분류·설정 발행은 기존 수동 workflow 지원을 유지하고 후속 단계에서 관리자 UI를 연결한다.
- 응답 불확실 시 5분 조회를 기다리고 자동으로 재호출하지 않는다. 명시적 재시도 전에 Actions에서 동일 UUID의 실행을 확인한다. 지연된 실행 가능성을 배제하지 못한 상태에서는 재시도하지 않는다.
- 공개 확인 실패 후 현재 release/manifest에서 정확한 sourceRevision과 페이지 응답을 대조한다. 변경 없음으로 끝난 발행 등 manifest가 이전 revision을 유지하거나 공개 주소를 확정하지 못한 철회는 직접 확인이 필요하다. 앱이 공개 저장소에 쓰기 권한을 얻는 대신 Pages 재실행은 운영자가 GitHub에서 수행한다.
- 실제 발행/비공개 전환은 검증된 운영자 지정 합성 글만 사용한다.
