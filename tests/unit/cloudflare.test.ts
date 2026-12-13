import { createHmac } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import { receiver } from '../../apps/backend/src/ingest';
import worker, { type Env } from '../../cloudflare';
import { evaluateWeb } from '../../packages/health/web';
import { type WebReport, type WebSample } from '../../packages/contracts';

const timestamp = Math.floor(Date.now() / 60000) * 60000;
const secret = 'synthetic-web-key';
const sample = (website: WebSample, at = timestamp): WebReport => ({
  version: 1,
  timestamp: at,
  website,
  wiki: { probe: 'up' },
});
const html = (title: string) =>
  new Response('<title>' + title + '</title>', {
    headers: { 'content-type': 'text/html' },
  });
const row = (edgeResponseStatus: number, count: number) => ({
  count,
  dimensions: { edgeResponseStatus },
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function runWorker(analytics: unknown) {
  const env: Env = {
    WEBSITE: { fetch: vi.fn<typeof fetch>(async () => html('Left4Craft — Test')) },
    ANALYTICS_TOKEN: 'test-token',
    ZONE_ID: 'fake-zone',
    REPORT_SECRET: secret,
    WEB_ENDPOINT: 'https://ingest.invalid/v1/web',
  };
  const store = vi.fn(async () => {});
  const emit = vi.fn();
  const read = vi.fn(async () => secret);
  const ingest = receiver(read, store, emit);
  const request = vi.fn<typeof fetch>(async (url, init) => {
    if (url === 'https://left4craft-wiki.pages.dev/') return html('Left4Craft Wiki');
    if (url === 'https://api.cloudflare.com/client/v4/graphql') return Response.json(analytics);
    if (url === env.WEB_ENDPOINT) return ingest.request(url, init);
    throw new Error('Unexpected request');
  });
  vi.stubGlobal('fetch', request);
  await worker.scheduled({ scheduledTime: timestamp }, env);
  expect(env.WEBSITE.fetch).toHaveBeenCalledWith('https://www.left4craft.org/', expect.anything());
  expect(request).toHaveBeenCalledWith('https://left4craft-wiki.pages.dev/', expect.anything());
  expect(read).toHaveBeenCalledWith('cloudflare');
  expect(emit).not.toHaveBeenCalled();
  expect(store).toHaveBeenCalledOnce();
  return { store, request };
}

test('scheduled checks reach the signed receiver with only per-host aggregate results', async () => {
  const { store, request } = await runWorker({
    data: {
      viewer: {
        zones: [
          {
            website: [row(200, 9), row(304, 4), row(403, 95), row(500, 3)],
            wiki: [row(429, 1), row(503, 2)],
          },
        ],
      },
    },
  });
  const [, init] = request.mock.calls.find(([url]) => String(url).includes('/graphql'))!;
  const { variables } = JSON.parse(String(init?.body));
  expect(variables.website).toMatchObject({
    requestSource: 'eyeball',
    clientRequestHTTPHost: 'www.left4craft.org',
    clientRequestPath: '/',
  });
  expect(variables.wiki.clientRequestHTTPHost).toBe('wiki.left4craft.org');
  expect(Date.parse(variables.website.datetime_lt) - Date.parse(variables.website.datetime_geq)).toBe(
    300000,
  );
  expect(store).toHaveBeenCalledWith(
    {
      version: 1,
      timestamp,
      website: { probe: 'up', traffic: { ok: 13, errors: 3 } },
      wiki: { probe: 'up', traffic: { ok: 0, errors: 2 } },
    },
    expect.any(Number),
  );
});

test('an analytics error does not erase either hosting check', async () => {
  const { store } = await runWorker({ errors: [{ message: 'denied' }] });
  expect(store).toHaveBeenCalledWith(sample({ probe: 'up' }), expect.any(Number));
});

test('web and plugin reports cannot be interchanged, forged or stale', async () => {
  const store = vi.fn(async () => {});
  const ingest = receiver(async (name) => (name === 'cloudflare' ? secret : 'plugin'), store);
  async function post(value: unknown, token = secret, path = '/v1/web') {
    const body = JSON.stringify(value);
    return (
      await ingest.request(path, {
        method: 'POST',
        body,
        headers: {
          'X-Left4Status-Signature': createHmac('sha256', token).update(body).digest('hex'),
        },
      })
    ).status;
  }
  const valid = sample({ probe: 'up' });
  expect(await post(valid, 'plugin')).toBe(403);
  expect(await post(valid, secret, '/v1/heartbeat')).toBe(400);
  expect(await post({ ...valid, server: 'proxy' })).toBe(400);
  expect(await post({ ...valid, timestamp: timestamp - 120000 })).toBe(400);
  expect(await post({ ...valid, timestamp: timestamp + 120000 })).toBe(400);
  expect(await post({ ...valid, wiki: { probe: 'up', traffic: { ok: -1, errors: 0 } } })).toBe(400);
  expect(store).not.toHaveBeenCalled();
});

test('quiet sites, blocked checks and contradictory signals have distinct meanings', () => {
  function twice(website: WebSample) {
    const first = evaluateWeb('website', timestamp, sample(website));
    return evaluateWeb('website', timestamp + 60000, sample(website, timestamp + 60000), first);
  }
  expect(twice({ probe: 'up', traffic: { ok: 0, errors: 0 } }).state).toBe('online');
  expect(twice({ probe: 'blocked' }).state).toBe('unknown');
  expect(twice({ probe: 'blocked', traffic: { ok: 4, errors: 0 } }).state).toBe('online');
  expect(twice({ probe: 'down', traffic: { ok: 6, errors: 0 } }).state).toBe('degraded');
  expect(twice({ probe: 'up', traffic: { ok: 8, errors: 2 } }).state).toBe('degraded');
  expect(twice({ probe: 'up', traffic: { ok: 1, errors: 1 } }).state).toBe('online');
  expect(twice({ probe: 'down' }).state).toBe('offline');
});

test('one report cannot confirm an incident twice, missing reports do not invent recovery', () => {
  const failed = sample({ probe: 'down' });
  const first = evaluateWeb('website', timestamp, failed);
  const repeat = evaluateWeb('website', timestamp + 60000, failed, first);
  expect(repeat.failures).toBe(1);
  expect(repeat.reported).toBeUndefined();
  const down = evaluateWeb(
    'website',
    timestamp + 61000,
    { ...failed, timestamp: timestamp + 60000 },
    repeat,
  );
  expect(down.reported).toBe('offline');
  const stale = evaluateWeb('website', timestamp + 240000, failed, down);
  expect(stale.state).toBe('unknown');
  expect(stale.reported).toBe('offline');
  const recovering = evaluateWeb(
    'website',
    timestamp + 300000,
    sample({ probe: 'up' }, timestamp + 300000),
    stale,
  );
  expect(recovering.reported).toBe('offline');
  expect(
    evaluateWeb('website', timestamp + 360000, sample({ probe: 'up' }, timestamp + 360000), recovering)
      .reported,
  ).toBe('online');
});
