# @blog/publisher

콘텐츠 검증, 공개본 생성, 반영, 공개 확인을 맡는다. 발행 workflow는 비공개 저장소에서 실행하고 이 코드를 가져다 쓴다.

```bash
node packages/publisher/src/cli.ts source ../tech-blog-content  # 비공개 원본
node packages/publisher/src/cli.ts public apps/web/src/content  # 공개본
```

오류가 있으면 종료 코드 1을 돌려준다. 경고는 실패로 처리하지 않는다.
