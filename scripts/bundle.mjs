import { readFileSync, writeFileSync } from 'node:fs';
import { posters } from './posters.mjs';
import { build } from 'esbuild';
const index = 'apps/web/build/index.html';
const template = readFileSync(index, 'utf8').replace('</head>', (await posters()) + '</head>');
writeFileSync(index, template);
if (!template.includes('<div id="root">') || !template.includes('/_app/'))
  throw new Error('Missing status page entry point');
for (const name of ['ingest', 'api', 'monitor', 'notify']) {
  const outfile = 'infrastructure/dist/' + name + '/index.cjs';
  await build({
    entryPoints: ['apps/backend/src/' + name + '.ts'],
    bundle: true,
    minify: true,
    define: {
      'import.meta.env': '{}',
      __STATUS_HTML__: JSON.stringify(template),
    },
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    outfile,
    logLevel: 'info',
  });
  const { default: entry } = await import('../' + outfile);
  if (typeof entry.handler !== 'function') throw new Error('Invalid handler: ' + name);
}
