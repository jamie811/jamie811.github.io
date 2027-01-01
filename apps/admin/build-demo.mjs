import { fileURLToPath } from 'node:url';
import { resolve, sep } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const root = fileURLToPath(new URL('./demo/', import.meta.url));
export async function buildDemo(outDir) {
  await build({
    root, configFile: false, envDir: false, publicDir: false, base: '/admin-demo/',
    plugins: [react(), {
      name: 'isolated-demo',
      generateBundle(_options, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type !== 'chunk') continue;
          for (const module of Object.keys(file.modules)) {
            if (module.startsWith('\0')) continue;
            const path = resolve(module);
            if (!path.startsWith(root) && !['react', 'react-dom', 'scheduler'].some(name => path.includes(sep + 'node_modules' + sep + name + sep))) throw new Error('Demo imported a non-demo module');
          }
        }
      },
    }],
    build: { outDir, emptyOutDir: true, sourcemap: false, modulePreload: { polyfill: false } },
  });
}
