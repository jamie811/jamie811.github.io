# 공개 저장소 CI/CD

- `ci.yml`: main 대상 PR 및 main push의 lint/typecheck/build/smoke test
- `deploy-pages.yml`: main push 또는 main 수동 실행에서 검사 통과한 정적 파일을 Pages에 배포하고 공개 `release.json` 및 noindex 확인

모든 외부 Actions는 release commit SHA로 고정했다. 빌드 job은 contents read이며 배포 job만 pages write 및 id-token write를 가진다. 집 서버나 비공개 콘텐츠 저장소에 접근하지 않는다. 발행 App 기반 교차 저장소 워크플로는 1-2 이후 별도 작업이다.
