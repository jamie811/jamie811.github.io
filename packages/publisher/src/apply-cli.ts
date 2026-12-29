/**
 * 반영 작업과 공개 확인. npm 패키지를 설치하지 않고 Node.js만으로 실행한다.
 * stage: 묶음을 다시 검사해 올린다 / commit: 커밋한다 / confirm: 실제 사이트를 확인한다
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { environment, run, setOutput, summarize } from './actions.ts';
import { commitMessage, stageBundle, type Metadata } from './bundle.ts';
import { confirmPublication } from './confirm.ts';
import { git, headOf } from './git.ts';
import { parseRevision, parseTargets, PublishError } from './targets.ts';

const commands: Record<string, () => Promise<void> | void> = {
  stage: () => {
    const result = stageBundle({
      bundle: environment('BUNDLE_DIR'),
      repository: environment('PUBLIC_DIR'),
      requested: parseTargets(environment('TARGETS'), environment('ACTION')),
      revision: parseRevision(environment('REVISION')),
    });
    if (result === 'stale') summarize('공개 저장소가 그사이 바뀌어 최신 상태에서 다시 검사합니다.');
    setOutput('result', result);
  },
  commit: () => {
    const repository = environment('PUBLIC_DIR');
    const { targets } = JSON.parse(readFileSync(join(environment('BUNDLE_DIR'), 'metadata.json'), 'utf8')) as Metadata;
    const bot = 'blog-publisher[bot]';
    git(repository, '-c', `user.name=${bot}`, '-c', `user.email=${bot}@users.noreply.github.com`, 'commit', '--quiet', '-m', commitMessage(targets));
    setOutput('commit', headOf(repository));
  },
  confirm: async () => {
    const repository = resolve(environment('PUBLIC_DIR'));
    const commit = parseRevision(environment('COMMIT'));
    const { siteConfig } = (await import(pathToFileURL(join(repository, 'apps/web/site.config.mjs')).href)) as { siteConfig: { url: string } };
    const pages = JSON.parse(environment('PAGES')) as { path: string; live: boolean }[];
    const reason = await confirmPublication({ site: siteConfig.url, repository, commit, pages });
    if (reason) {
      throw new PublishError([
        `공개 확인 필요: ${reason}`,
        '공개 저장소에는 반영됐지만 사이트에서 확인하지 못했습니다. 공개 저장소의 Actions에서 배포 결과를 보고, 실패했으면 배포만 다시 실행하세요.',
      ]);
    }
    summarize('### 발행을 마쳤습니다', '', ...pages.map(({ path, live }) => `- ${new URL(path, siteConfig.url).href}: ${live ? '열림' : '비공개(404)'}`));
  },
};

await run(() => {
  const command = commands[process.argv[2] ?? ''];
  if (!command) throw new PublishError('사용법: node packages/publisher/src/apply-cli.ts <stage|commit|confirm>');
  return command();
});
