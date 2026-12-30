import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { siteConfig } from '../apps/web/site.config.mjs';

test('정식 공개(noindex 해제)한 사이트에는 샘플 콘텐츠가 없다', () => {
  const content = new URL('../apps/web/src/content/', import.meta.url);
  const samples = ['posts', 'projects'].filter((folder) => existsSync(new URL(folder, content))).flatMap((folder) =>
    readdirSync(new URL(folder, content)).filter((name) => name.startsWith('sample-')),
  );
  if (!siteConfig.noindex) assert.deepEqual(samples, []);
});
