import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** Écrit sw.js une fois le site construit, avec la liste exacte de ses fichiers et leur empreinte. */
const serviceWorker = (): Plugin => {
  let out = 'dist';
  return {
    name: 'noxara-sw', apply: 'build', configResolved(c) { if (!c.build.ssr) out = c.build.outDir; },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(join(out, '/').length).replaceAll('\\', '/')).filter((f) => f !== 'sw.js' && !f.startsWith('captures/')).sort();
      const src = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8'), h = createHash('sha256').update(version).update(src);
      for (const f of files) h.update(f).update(readFileSync(join(out, f)));
      // La page est rangée sous « ./ », l'adresse par laquelle on l'ouvre.
      const list = files.map((f) => (f === 'index.html' ? './' : f));
      writeFileSync(join(out, 'sw.js'), src.replace('__VERSION__', version).replace('__BUILD__', h.digest('hex').slice(0, 12)).replace('__FILES__', () => JSON.stringify(list)));
    },
  };
};

// base relative : le même build fonctionne sur GitHub Pages (/depot/) et en local.
export default defineConfig({
  base: './',
  plugins: [react(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 700, // three.js, chargé à part
    rollupOptions: { output: { manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : undefined) } },
  },
  worker: { format: 'es' },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
