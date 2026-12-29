import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { siteConfig } from './site.config.mjs';

export default defineConfig({
  site: siteConfig.url,
  output: 'static',
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
});
