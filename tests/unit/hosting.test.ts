import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { test, expect } from 'vitest';

test('classic Amplify receives a configured ZIP and the workflow checks the final job', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'left4status-test-'));
  const api = 'https://example.lambda-url.ca-central-1.on.aws/';
  const web = join(cwd, 'apps/web/build');
  try {
    for (const path of ['_app', 'services', 'icons']) mkdirSync(join(web, path), { recursive: true });
    for (const path of ['favicon.ico', 'logo.png', 'index.html'])
      writeFileSync(join(web, path), 'example');
    const zip = resolve('scripts/console-zip.mjs');
    expect(spawnSync('node', [zip], { cwd }).status).not.toBe(0);
    const output = execFileSync('node', [resolve('scripts/configure-site.mjs'), api], {
      cwd,
      encoding: 'utf8',
    });
    expect(JSON.parse(output.slice(output.indexOf('[')))).toEqual([
      { source: '/', status: '200', target: api + 'pages' },
      { source: '/index.html', status: '200', target: api + 'pages' },
      { source: '/services/<*>', status: '200', target: api + 'pages/services/<*>' },
    ]);
    execFileSync('node', [zip], { cwd });
    const archive = join(cwd, 'build/left4status-console.zip');
    expect(
      JSON.parse(execFileSync('unzip', ['-p', archive, 'status-config.json'], { encoding: 'utf8' })),
    ).toEqual({ api });

    // Shell function doubles keep the test offline and record only operation names.
    const harness = `
      aws() {
        echo "$2" >> operations
        case "$2" in
          create-deployment) echo '{"jobId":"42","zipUploadUrl":"https://example.invalid/upload"}' ;;
          start-deployment) [[ "$*" == *"--job-id 42"* ]] ;;
          get-job) echo "$RESULT" ;;
          *) return 1 ;;
        esac
      }
      curl() {
        if [[ "$1" == --config ]]; then
          grep -q 'example.invalid/upload' || return 1
          echo upload >> operations
        else
          echo verify >> operations
          cat apps/web/build/status-config.json
        fi
      }
      source "$PUBLISH"
    `;
    function publish(result: string) {
      writeFileSync(join(cwd, 'operations'), '');
      const run = spawnSync('bash', ['-c', harness, 'test', archive], {
        cwd,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          RESULT: result,
          PUBLISH: resolve('scripts/publish.sh'),
        },
      });
      expect(run.stdout + run.stderr).not.toContain('example.invalid/upload');
      return {
        status: run.status,
        steps: readFileSync(join(cwd, 'operations'), 'utf8').trim().split('\n'),
      };
    }
    const steps = ['create-deployment', 'upload', 'start-deployment', 'get-job'];
    expect(publish('SUCCEED')).toEqual({ status: 0, steps: [...steps, 'verify'] });
    expect(publish('FAILED')).toEqual({ status: 1, steps });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
