# @blog/publisher

콘텐츠 검증기. 공개본 생성과 발행은 1-7에서 추가한다.

```bash
node packages/publisher/src/cli.ts source ../tech-blog-content  # 비공개 원본
node packages/publisher/src/cli.ts public apps/web/src/content  # 공개본
```

오류가 있으면 종료 코드 1을 돌려준다. 경고는 실패로 처리하지 않는다.
