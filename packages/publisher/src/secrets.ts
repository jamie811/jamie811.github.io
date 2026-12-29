/** 흔한 비밀값의 모양. 모든 비밀값을 찾지는 못하므로 사람의 확인을 대신하지 않는다. */
const patterns: [name: string, pattern: RegExp][] = [
  ['개인키', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['GitHub 토큰', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['AWS 접근 키', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Google API 키', /\bAIza[A-Za-z0-9_-]{35}/],
  ['AI 서비스 키', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ['Slack 토큰', /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
];

/** 값은 돌려주지 않는다. 로그에 비밀값이 남지 않게 종류만 알린다. */
export const findSecretKinds = (text: string): string[] =>
  patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
