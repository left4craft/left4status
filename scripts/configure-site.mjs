import { writeFile } from 'node:fs/promises';
const url = new URL(process.argv[2]);
if (
  url.protocol !== 'https:' ||
  !url.hostname.endsWith('.lambda-url.ca-central-1.on.aws') ||
  url.pathname !== '/'
)
  throw new Error('Unexpected Lambda URL');
await writeFile('apps/web/build/status-config.json', JSON.stringify({ api: url.origin + '/' }));
