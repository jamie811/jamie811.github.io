/** 발행한 내용이 실제 사이트에 보이는지 확인한다. 외부 패키지를 쓰지 않는다. */
import { gitSucceeds, isAncestor } from './git.ts';

export interface ConfirmRequest {
  site: string;
  /** 이력이 있는 공개 저장소. 더 새로운 commit인지 비교할 때 쓴다. */
  repository: string;
  commit: string;
  pages: { path: string; live: boolean }[];
  timeoutMs?: number;
  intervalMs?: number;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 확인되면 undefined, 끝까지 확인하지 못하면 마지막 이유를 돌려준다. */
export const confirmPublication = async (request: ConfirmRequest): Promise<string | undefined> => {
  const { site, repository, commit, pages, timeoutMs = 15 * 60_000, intervalMs = 15_000 } = request;
  const get = (path: string) => {
    const url = new URL(path, site);
    // 캐시에 남은 이전 파일을 받지 않게 한다.
    url.searchParams.set('check', `${commit.slice(0, 12)}-${Date.now()}`);
    return fetch(url, { signal: AbortSignal.timeout(15_000), headers: { 'cache-control': 'no-cache' } });
  };

  const check = async (): Promise<string | undefined> => {
    const response = await get('/release.json');
    if (!response.ok) return `release.json을 열 수 없습니다 (${response.status})`;
    const live = ((await response.json()) as { commit?: unknown }).commit;
    if (typeof live !== 'string' || !/^[0-9a-f]{40}$/.test(live)) return 'release.json을 읽을 수 없습니다';
    if (live !== commit) {
      if (!gitSucceeds(repository, 'cat-file', '-e', `${live}^{commit}`)) gitSucceeds(repository, 'fetch', '--quiet', 'origin', 'main');
      if (!isAncestor(repository, commit, live)) return `아직 이전 버전이 보입니다 (${live.slice(0, 7)})`;
    }
    for (const page of pages) {
      const { status } = await get(page.path);
      if (page.live && status !== 200) return `${page.path}가 열리지 않습니다 (${status})`;
      if (!page.live && status !== 404) return `${page.path}가 아직 열립니다 (${status})`;
    }
    return undefined;
  };

  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let reason: string | undefined;
    try {
      reason = await check();
    } catch {
      reason = '사이트에 연결할 수 없습니다';
    }
    if (reason === undefined) return undefined;
    if (Date.now() + intervalMs > deadline) return reason;
    console.log(`확인 중: ${reason}`);
    await wait(intervalMs);
  }
};
