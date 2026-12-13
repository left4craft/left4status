import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { services } from '../../config/services';

export default defineConfig({
  publicDir: 'static',
  build: { outDir: 'build', assetsDir: '_app' },
  plugins: [
    react(),
    tailwindcss(),
    {
      // Amplify serves directory indexes. Give every service a direct entry point
      // with the same hashed assets as the overview and no SPA rewrites.
      name: 'service-pages',
      enforce: 'post',
      generateBundle(_, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset') this.error('Missing status index');
        for (const { id, name } of services) {
          this.emitFile({
            type: 'asset',
            fileName: `services/${id}/index.html`,
            source: String(index.source).replace('<title>', `<title>${name} · `),
          });
        }
      },
    },
  ],
});
