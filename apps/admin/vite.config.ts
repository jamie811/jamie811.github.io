import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const site: {siteConfig:{url:string}} = await import(new URL('../web/site.config.mjs',import.meta.url).href);
const origin=new URL(site.siteConfig.url);
if(origin.protocol!=='https:')throw new Error('Expected HTTPS public site');
export default defineConfig({ plugins: [react(), tailwindcss()], define: {__PUBLIC_SITE_URL__:JSON.stringify(origin.href)} });
