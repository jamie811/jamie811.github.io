# CI/CD

- `ci.yml`: PR과 `main` push에서 lint, 타입 검사, 콘텐츠 검사, 빌드, 테스트를 실행한다.
- `deploy-pages.yml`: 같은 검사를 통과한 결과를 GitHub Pages에 배포하고, `release.json`으로 실제 배포된 버전을 확인한다.
- `admin-image.yml`: 관리자 코드가 바뀌면 이미지를 만들어 실제 배포 설정으로 실행해 본다. `main`에 들어간 뒤에만 GHCR에 올린다.

외부 Action은 commit SHA로 고정해 내용이 바뀌어도 영향을 받지 않는다. 빌드에는 읽기 권한만 주고 배포 작업에만 Pages 쓰기 권한을 준다. 콘텐츠 발행 workflow는 비공개 저장소에 있다.
