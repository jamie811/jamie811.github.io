# 관리자 API

관리자 화면이 쓰는 서버(Hono). 지금은 상태 확인(`/healthz`)만 있고, 로그인과 글 저장은 2-2부터 넣는다. 설계는 [ARCHITECTURE](../../docs/ARCHITECTURE.md), 배포는 [deploy](../../deploy/README.md)에 있다.

```bash
npm start -w @blog/api   # http://127.0.0.1:8787/healthz
npm test -w @blog/api
```
