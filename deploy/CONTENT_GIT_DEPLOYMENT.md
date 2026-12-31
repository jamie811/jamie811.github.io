# 2-4 관리자 콘텐츠 Git 연결

이 단계에서는 기존 로그인 App을 수정하거나 사용하지 않는다. 공개 저장소에 쓰기 권한을 부여하지 않는다. 실제 쓰기는 개발·CI 검증 및 운영자 승인 후 합성 콘텐츠로 먼저 검증한다.

## GitHub App 준비

GitHub 개인 계정 Settings → Developer settings → GitHub Apps → New GitHub App. 별도 콘텐츠 관리 App을 만든다. Homepage URL은 운영자 관리 사이트를 사용한다. 사용자 인증용 Redirect URI, Setup URL, Device Flow, OAuth during installation, Webhook 및 이벤트 구독은 이 용도에는 필요하지 않다.

- Repository permissions: Contents Read and write, Metadata Read-only(자동). Actions 및 Workflows는 부여하지 않는다.
- Organization permissions / Account permissions: 없음.
- Install app: Only on this account, Only select repositories, 비공개 콘텐츠 저장소 하나만 선택.
- App ID는 앱 General에서, Installation ID는 [개인 계정 설치 관리 화면](https://github.com/settings/installations)의 해당 App Configure URL 끝 숫자로 확인한다. Private key는 2026-10-13 이후 UI의 Credentials → Key pairs → New key에서 발급한다([키 관리 공식 문서](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/managing-private-keys-for-github-apps)). 운영자가 안전한 로컬 위치에 보관하며 키를 채팅 또는 Git에 올리지 않는다.

[GitHub App 설치 토큰 공식 문서](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation), [조건부 커밋](https://docs.github.com/en/graphql/reference/commits).

## 서버 반영

관리자 배포 디렉터리의 기존 `secrets/` 아래에 전용 하위 디렉터리 `content-git/`를 새로 생성한다. API Compose는 이 디렉터리만 별도의 읽기 전용 mount로 사용하며 로그인 설정·Tunnel·백업 키와 분리한다. 새 Compose를 배포하기 전 빈 디렉터리라도 존재해야 한다. 비root UID/GID 1000이 읽을 수 있도록 디렉터리 0700, 설정 파일 0400 또는 0600, 소유 UID/GID 1000을 사용한다. 서버의 실제 경로는 이 공개 문서에 기록하지 않는다.

`content-git/config.json`의 필드: `appId`(숫자 문자열), `installationId`(숫자 문자열), `privateKey`(PEM 원문 문자열, JSON 인코딩). 파일은 로컬에서 JSON 직렬화 도구로 생성한다. 터미널 출력이나 채팅에 PEM을 넣지 않는다. 예시 값은 등록하지 않는다. 존재하지 않거나 읽을 수 없는 설정이면 로컬 편집만 제공한다. 자격 증명 설정 후 API 재배포가 필요하다. 기존 백업 파일에도 비밀값을 넣지 않는다.

## 통합 시험

- 새 이미지 배포 전 2-3 백업·별도 복원 시험 및 이전 이미지 digest 확인.
- 기존 인증·Tunnel 통과, 목록에서 Git 연결 상태 확인. Git 미연결 상태에서 작성/임시저장, 재접속, 2초 대기, 저장 실패 및 복원 확인.
- 운영자가 승인한 고유 ID의 합성 글(기존 분류 ID 사용)만 Git 저장, 비공개 Git에서 정확한 Markdown 경로 및 커밋 확인, 재저장 시 중복 없음, 별도 탭 충돌 처리, 실제 공개 저장소 변경 없음 확인. 기존 콘텐츠 수정·삭제·발행은 테스트하지 않는다.
- 운영 초기 이미지/컨테이너·백업 회귀 검증 후 사용자 결과를 단계별 검증 문서에 기록한다. 운영 자동 백업 활성화와 외부 저장소는 별도 결정이다.

