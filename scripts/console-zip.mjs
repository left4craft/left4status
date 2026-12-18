import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

mkdirSync('build', { recursive: true });
const temp = resolve('build', randomUUID() + '.zip');
// zip silently skips missing inputs. A deployment without the API URL cannot work.
if (!statSync('apps/web/build/status-config.json').isFile())
  throw new Error('Missing site configuration');
execFileSync(
  'zip',
  [
    '-qr',
    temp,
    'index.html',
    '_app',
    'services',
    'icons',
    'favicon.ico',
    'logo.png',
    'robots.txt',
    'sitemap.xml',
    'status-config.json',
  ],
  {
    cwd: 'apps/web/build',
  },
);
renameSync(temp, 'build/left4status-console.zip');
