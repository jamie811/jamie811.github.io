# 관리자 서버 배포

| 파일 | 하는 일 |
|---|---|
| `server-check.sh` | 서버 상태를 읽기만 하는 점검. IP 주소와 이름은 출력하지 않음 |
| `compose.yml` | 관리자 서비스 실행 설정 |
| `deploy.sh` | 이미지 배포, 실패 시 직전 버전 복구 |

서버에는 `/srv/blog-admin/`에 `compose.yml`, `deploy.sh`를 둔다. `data/`는 `10001` 사용자만 쓴다. `data/`, `secrets/`, `releases/`는 저장소에 올리지 않는다.

```bash
./deploy.sh sha256:...   # Actions 실행 요약에 나온 명령
./deploy.sh status
./deploy.sh rollback
```
