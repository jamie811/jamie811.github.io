// 주소를 옮길 때는 url만 바꾼다. 블로그 이름과 설명은 src/content/settings/site.yml에서 관리한다.
export const siteConfig = Object.freeze({
  url: 'https://techlog.bytawan.com/',
  noindex: false,
  // 검색엔진의 사이트 소유 확인 값. 공개되는 값이며 지우면 확인이 풀린다.
  verification: {
    'google-site-verification': '7wnJTRMdgHrVAZleq-E9LzMixBDEN2uBP0mnOG_DTPw',
    'naver-site-verification': '94eebb718b423ecf13ffbc098c8c5b5d0b092c73',
  },
});
