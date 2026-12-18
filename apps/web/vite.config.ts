import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { services } from '../../config/services';
import { canonical, servicePage } from './src/lib/metadata';

export default defineConfig({
  publicDir: 'static',
  // If a face misses first paint, keep the fallback for this navigation.
  css: {
    postcss: {
      plugins: [
        {
          postcssPlugin: 'stable-status-fonts',
          Declaration: {
            'font-display': (decl) => {
              if (decl.value === 'swap') decl.value = 'optional';
            },
          },
        },
      ],
    },
  },
  build: { outDir: 'build', assetsDir: '_app' },
  plugins: [
    react(),
    tailwindcss(),
    {
      // Amplify serves directory indexes. Give every service a direct entry point
      // with the same hashed assets as the overview and no SPA rewrites.
      name: 'service-pages',
      enforce: 'post',
      // Discover the Latin fonts in the first HTML response, before CSS parsing.
      transformIndexHtml(_, { bundle }) {
        return Object.values(bundle ?? {})
          .filter(({ fileName }) =>
            /\/(jersey-10-latin-400|plus-jakarta-sans-latin-wght)-normal-[^/]+\.woff2$/.test(fileName),
          )
          .map(({ fileName }) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              href: '/' + fileName,
              crossorigin: true,
            },
            injectTo: 'head-prepend' as const,
          }));
      },
      generateBundle(_, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset') this.error('Missing status index');
        for (const service of services) {
          this.emitFile({
            type: 'asset',
            fileName: `services/${service.id}/index.html`,
            source: servicePage(String(index.source), service),
          });
        }
        const urls = [canonical(), ...services.map(canonical)];
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
            ...urls.map((url) => `  <url><loc>${url}</loc></url>`),
            '</urlset>',
          ].join('\n'),
        });
      },
    },
  ],
});
