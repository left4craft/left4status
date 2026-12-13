import { build } from 'esbuild';
for (const name of ['ingest', 'api', 'monitor', 'notify']) {
  const outfile = 'infrastructure/dist/' + name + '/index.cjs';
  await build({
    entryPoints: ['apps/backend/src/' + name + '.ts'],
    bundle: true,
    minify: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    outfile,
    logLevel: 'info',
  });
  const { default: entry } = await import('../' + outfile);
  if (typeof entry.handler !== 'function') throw new Error('Invalid handler: ' + name);
}
