---
id: sample-full
slug: sample-full
previousSlugs: [sample-old]
title: "[샘플] 모든 항목을 채운 글"
description: 화면과 콘텐츠 구조를 확인하기 위한 가짜 글입니다.
summary: 이 글은 가짜입니다. 핵심 요약, 참고 자료, 기술 버전이 화면에 표시되는지 확인하는 데 사용합니다.
categoryId: development
tagIds: [troubleshooting, tech-review]
createdAt: 2026-12-29T00:00:00Z
updatedAt: 2026-12-29T01:00:00Z
cover:
  src: ./cover.webp
  alt: 회색 배경 위에 옅은 사각형이 놓인 샘플 이미지
featured: true
references:
  - title: Astro Content Collections
    url: https://docs.astro.build/en/guides/content-collections/
    publisher: Astro
    accessedAt: 2026-12-29
technologyVersions:
  - name: Astro
    version: "7.5.4"
  - name: Node.js
    version: "24.24.0"
relatedPosts: [sample-minimal]
---

이 글의 내용은 모두 가짜이며 정식 공개 전에 삭제합니다.

## 긴 문단

한국어 본문의 줄 길이와 줄 간격을 확인하기 위한 문장입니다. 문장이 여러 줄로 이어질 때 단어가 중간에서 끊기지 않는지, 영문 용어인 content collections와 숫자 2026이 섞여도 자연스럽게 읽히는지 살펴봅니다.

## 코드

```ts
export const greeting = (name: string): string => `안녕하세요, ${name}님. 이 줄은 좁은 화면에서 가로로 스크롤되는지 확인하려고 일부러 길게 썼습니다.`;
```

### 표

| 항목 | 값 | 설명 |
|---|---|---|
| 예시 A | 1 | 실제 측정값이 아님 |
| 예시 B | 2 | 실제 측정값이 아님 |

## 이미지

![옅은 사각형이 놓인 샘플 이미지](./cover.webp)
