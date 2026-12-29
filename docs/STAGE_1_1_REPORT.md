# 1-1 초기 개발 환경 검증

- 기준: v2.2 / 2026-12-29
- 범위: 공개 Astro 앱의 초기화, 버전 고정, 검사 환경, GitHub Actions 테스트 배포. 디자인·콘텐츠 schema·발행 App·관리자는 미구현.
- Node.js 24.24.0 / npm 11.21.3 (LTS 런타임, 정확한 버전 고정)
- Astro 7.5.4 / React·React DOM 19.3.1 / TypeScript 6.0.3 / Tailwind CSS 4.3.5 / ESLint 10.17.0
- TypeScript 최신 7.x 대신 Astro Check와 typescript-eslint가 함께 지원하는 6.0.3 선택.
- 직접 의존성 고정(`.npmrc` save-exact), 간접 의존성 잠금(`package-lock.json`), CI는 `npm ci` 사용.

## 로컬 검사
- npm 의존성 설치 및 잠금 파일 기반 `npm ci` 재설치: 성공.
- `npm run lint`: 성공 (경고 0을 조건으로 실행).
- `npm run typecheck`: 성공 (오류 0·경고 0·힌트 0).
- `npm run build`: 정적 index.html 및 release.json 생성 성공.
- `npm test`: 4/4 성공 (한국어·noindex, React island 정적 출력, Tailwind CSS, release marker).
- 첫 타입 검사에서 Node 타입 정의 누락을 발견해 @types/node 추가 및 node:process import 후 재검사 통과.

- 로컬 Chromium 상호작용 검사: 실행 환경의 Chromium 바이너리 부재로 수행 불가. React hydration 출력은 smoke test에서 검증했고, 실제 클릭은 배포 후 브라우저로 확인한다.

## 원격 CI / Pages

- PR CI: 원격 실행 확인 예정.
- main 배포: 원격 배포 실행 후 정확한 release.json commit과 홈페이지 noindex를 확인할 예정.
- 초기 테스트 페이지는 정식 디자인이 아니며 실제 초안, 개인 정보 및 외부 서비스 연동을 포함하지 않는다.

## 후속 단계
- 1-2 발행 App 권한/검증·반영 분리, 승인 공개본만 별도 빌드 job으로 전달하고 비공개 원본·토큰 격리.
- 1-3 콘텐츠 schema.
- 1-4 사용자 디자인 승인 후 실제 공개 UI.
- 1-7 발행 대상의 정확한 revision/상태까지 공개 확인.
