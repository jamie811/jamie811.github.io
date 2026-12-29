/** GitHub Actions에서 쓰는 공통 입출력. 외부 패키지를 쓰지 않는다. */
import { appendFileSync } from 'node:fs';
import { PublishError } from './targets.ts';

export const environment = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new PublishError(`환경변수 ${name}이 필요합니다`);
  return value;
};

export const setOutput = (name: string, value: string) => {
  if (/[\r\n]/.test(value)) throw new Error(`${name}에 줄바꿈을 쓸 수 없습니다`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
};

export const summarize = (...lines: string[]) => {
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n\n`);
};

export const run = async (task: () => Promise<void> | void) => {
  try {
    await task();
  } catch (error) {
    if (!(error instanceof PublishError)) throw error;
    summarize('### 발행하지 않았습니다', '', ...error.reasons.map((reason) => `- ${reason}`));
    process.exitCode = 1;
  }
};
