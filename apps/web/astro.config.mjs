import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { siteConfig } from './site.config.mjs';
import { markdownFeatures } from '@blog/shared';
import { buildDemo } from '../admin/build-demo.mjs';
import { fileURLToPath } from 'node:url';

// 시험용 콘텐츠로 빌드할 때는 결과와 캐시를 실제 사이트와 나눈다.
const fixture = process.env.CONTENT_DIR;

export default defineConfig({
  site: siteConfig.url,
  output: 'static',
  ...(fixture && { outDir: './dist-fixture', cacheDir: './node_modules/.astro-fixture' }),
  trailingSlash: 'always',
  integrations: [react(), {
    name: 'admin-demo-static-build',
    hooks: { 'astro:build:done': async ({ dir }) => {
      await buildDemo(fileURLToPath(new URL('admin-demo/', dir)));
    } },
  }],
  markdown: {
    ...markdownFeatures,
    shikiConfig: {
      themes: { light: 'github-light-high-contrast', dark: 'github-dark-high-contrast' },
      // 색은 global.css에서 테마에 맞춰 고른다.
      defaultColor: false,
    },
  },
  vite: {
    plugins: [tailwindcss()],
    ...(fixture && {
      resolve: { alias: [{ find: /^\.\.\/content\/manifest\.json$/, replacement: `${fixture}/manifest.json` }] },
    }),
  },
});
