# 1-6 SEO·GEO, 크롤러 정책, 404 검증 기록

- 기준: v2.3 / 2026-12-29
- 범위: PUB-09, 10, 15. 함께 첫 화면의 소개 글을 계정 아이콘으로 바꿨다(PUB-02).

## 만든 것

| 항목 | 내용 |
|---|---|
| 페이지 정보 | 고유한 제목, 설명, canonical, 공유 정보(Open Graph) |
| 공유 이미지 | `seo.ogImage` → 표지 → 사이트 기본 이미지(`src/assets/og.png`) 순 |
| JSON-LD | 첫 화면 `WebSite`, 소개 `ProfilePage`·`Person`, 글 `BlogPosting`·`BreadcrumbList`, 프로젝트 `BreadcrumbList` |
| `sitemap.xml` | 공개 페이지만. 날짜는 콘텐츠의 발행·수정일. 검색 화면, 404, 이동 페이지 제외 |
| `rss.xml` | 최신 글 20개의 제목과 소개 |
| 404 | 검색과 전체 글로 안내. 항상 `noindex` |
| 이전 주소 | `previousSlugs`마다 이동 페이지. canonical은 새 주소 |

새 패키지는 없다. GitHub, LinkedIn 아이콘은 simple-icons 13.21.0(CC0 1.0)의 모양을 가져왔다. 계정은 `settings/site.yml`의 `author.profiles`에 주소를 추가하면 첫 화면, 소개, JSON-LD에 함께 나온다.

## 크롤러 정책

AI 학습용 수집은 막아 달라고 요청하고, 검색엔진과 AI 검색, 사용자 요청은 허용한다.

| 이름 | 회사 | 확인 |
|---|---|---|
| `__usage_ai-training` | 여러 회사 공통 신호(IETF 초안) | Google은 2027년 지원 목표로 발표 |
| `GPTBot` | OpenAI | 공식 문서 |
| `ClaudeBot` | Anthropic | 공식 문서 |
| `Google-Extended` | Google | 공식 문서. 검색 노출과 순위에는 영향이 없지만 Gemini 앱이 답변 근거로 쓰는 것도 함께 제한된다 |
| `Applebot-Extended` | Apple | 공식 문서 |
| `meta-externalagent`, `Amazonbot`, `CCBot`, `cohere-training-data-crawler` | Meta, Amazon, Common Crawl, Cohere | 2차 자료. Meta와 Amazon은 학습 외 용도도 겸한다 |
| `Bytespider` | ByteDance | 공식 문서 없음 |

- `robots.txt`는 요청이다. 따르지 않는 크롤러를 막지 못한다.
- 저장소가 공개되어 있어 GitHub를 통한 수집에는 이 설정이 적용되지 않는다.
- 공통 신호의 지원 시점과 이름은 정식 공개 때(1-8) 다시 확인한다.

공식 문서: [OpenAI](https://developers.openai.com/api/docs/bots), [Anthropic](https://support.claude.com/en/articles/8896518), [Google-Extended](https://developers.google.com/crawling/docs/google-extended), [Google 공통 신호](https://developers.google.com/search/blog/2026/10/ai-training-control), [Apple](https://support.apple.com/en-euro/119829)

## 확인한 것

| 항목 | 결과 |
|---|---|
| 자동 시험 | 81개 통과. 깨진 링크·이미지·페이지 안 이동, canonical, JSON-LD와 화면 일치, sitemap 날짜 포함 |
| 정식 공개 상태 | 주소를 바꾸고 `noindex`를 푼 빌드에서 sitemap 안내, canonical, `noindex` 해제가 함께 바뀜. 샘플이 남아 있으면 시험이 실패함 |
| 접근성 | axe-core로 9개 화면을 360·1440px, 낮·밤에서 검사해 위반 0건 |
| 이전 주소 | 브라우저에서 새 주소로 이동 |

배포 확인 단계의 `noindex` 검사는 이제 `site.config.mjs`의 설정을 따른다(1-1에서 남긴 문제).

## 남은 것

- 구글 리치 결과 시험과 링크 공유 미리보기는 정식 주소가 있어야 확인할 수 있어 1-8에서 한다.
- LinkedIn 등 다른 계정 주소
