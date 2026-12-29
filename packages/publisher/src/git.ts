import { execFileSync } from 'node:child_process';

/** 셸을 거치지 않으므로 입력값이 명령으로 실행되지 않는다. */
export const git = (repository: string, ...args: string[]): string =>
  execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

export const gitSucceeds = (repository: string, ...args: string[]): boolean => {
  try {
    git(repository, ...args);
    return true;
  } catch {
    return false;
  }
};

export const headOf = (repository: string) => git(repository, 'rev-parse', 'HEAD').trim();

export const isAncestor = (repository: string, older: string, newer: string) =>
  gitSucceeds(repository, 'merge-base', '--is-ancestor', older, newer);
