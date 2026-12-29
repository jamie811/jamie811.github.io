# @blog/shared

글, 프로젝트, 소개, 분류, 사이트 설정, 공개 manifest의 schema와 타입. 규칙은 `docs/ARCHITECTURE.md` 8장을 따른다.

- `sourceSchemas`: 비공개 원본용. `status`, `notes` 포함
- `publicSchemas`: 공개본용
- `createPublicSchemas(image)`: Astro에서 이미지 필드를 `image()`로 바꿀 때 사용
- `toPublicPost` 등: 원본에서 비공개 항목과 미발행 관련 글을 제거

Node.js가 TypeScript를 직접 실행하므로 빌드 단계가 없다.
