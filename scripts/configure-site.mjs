import { writeFile } from 'node:fs/promises';
const url = new URL(process.argv[2]);
if (
  url.protocol !== 'https:' ||
  !url.hostname.endsWith('.lambda-url.ca-central-1.on.aws') ||
  url.pathname !== '/'
)
  throw new Error('Unexpected Lambda URL');
await writeFile('apps/web/build/status-config.json', JSON.stringify({ api: url.origin + '/' }));

// Classic Amplify app-level rewrites are managed once by the owner in the console.
const rewrites = [
  { source: '/', status: '200', target: url.origin + '/pages' },
  { source: '/index.html', status: '200', target: url.origin + '/pages' },
  { source: '/services/<*>', status: '200', target: url.origin + '/pages/services/<*>' },
];
console.log('Amplify Hosting page rewrites');
console.log(JSON.stringify(rewrites, null, 2));
