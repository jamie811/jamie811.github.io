/** 검증 작업: 비공개 원본에서 공개본 묶음을 만든다. 쓰기 토큰이 없는 작업에서 실행한다. */
import { environment, run, setOutput, summarize } from './actions.ts';
import { preparePublication } from './prepare.ts';
import { parseRevision, parseTargets, targetKey } from './targets.ts';

await run(async () => {
  const { result, targets, pages, base, warnings } = await preparePublication({
    source: environment('SOURCE_DIR'),
    repository: environment('PUBLIC_DIR'),
    output: environment('BUNDLE_DIR'),
    requested: parseTargets(environment('TARGETS'), environment('ACTION')),
    revision: parseRevision(environment('REVISION')),
    now: new Date(),
  });
  setOutput('result', result);
  setOutput('base', base);
  setOutput('pages', JSON.stringify(pages));
  summarize(
    result === 'unchanged' ? '### 바뀐 내용이 없습니다' : '### 원본 검사를 통과했습니다',
    '',
    ...targets.map((target) => `- ${targetKey(target)}: ${target.action === 'publish' ? '공개' : '비공개 전환'}`),
    ...warnings.map(({ file, message }) => `- 경고 ${file}: ${message}`),
  );
});
