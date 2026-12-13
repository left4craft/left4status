import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

mkdirSync('build', { recursive: true });
const temp = resolve('build', randomUUID() + '.zip');
// Package only the static build, excluding any previous instance's API config.
execFileSync(
  'zip',
  ['-qr', temp, 'index.html', '_app', 'services', 'icons', 'favicon.ico', 'logo.png'],
  {
    cwd: 'apps/web/build',
  },
);
renameSync(temp, 'build/left4status-console.zip');
