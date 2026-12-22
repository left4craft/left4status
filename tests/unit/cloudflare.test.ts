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

async function runWorker(analytics: Record<string, unknown>, zones: Partial<Env> = {}) {
  const env: Env = {
    WEBSITE: { fetch: vi.fn<typeof fetch>(async () => html('Left4Craft — Test')) },
    ANALYTICS_TOKEN: 'test-token',
    ZONE_ID: 'fake-zone',
    ...zones,
    REPORT_SECRET: secret,
    WEB_ENDPOINT: 'https://ingest.invalid/v1/web',
  };
  const store = vi.fn(async () => {});
  const emit = vi.fn();
  const read = vi.fn(async () => secret);
  const ingest = receiver(read, store, emit);
  const request = vi.fn<typeof fetch>(async (url, init) => {
    if (url === 'https://left4craft-wiki.pages.dev/') return html('Left4Craft Wiki');
    if (url === 'https://l4c.link/') return Response.redirect('https://www.left4craft.com/');
    if (url === 'https://left4craft.download/') return html('Left4Craft Downloads');
    if (url === 'https://api.cloudflare.com/client/v4/graphql') {
      const { filter } = JSON.parse(String(init?.body)).variables;
      const rows = analytics[filter.clientRequestHTTPHost];
      return Response.json(
        rows
          ? { data: { viewer: { zones: [{ traffic: rows }] } } }
          : { errors: [{ message: 'denied' }] },
      );
    }
    if (url === env.WEB_ENDPOINT) return ingest.request(url, init);
    throw new Error('Unexpected request');
  });
  vi.stubGlobal('fetch', request);
  await worker.scheduled({ scheduledTime: timestamp }, env);
  expect(env.WEBSITE.fetch).toHaveBeenCalledWith('https://www.left4craft.com/', expect.anything());
  expect(request).toHaveBeenCalledWith('https://left4craft-wiki.pages.dev/', expect.anything());
  expect(read).toHaveBeenCalledWith('cloudflare');
  expect(emit).not.toHaveBeenCalled();
  expect(store).toHaveBeenCalledOnce();
  return { store, request };
}

test('scheduled checks reach the signed receiver with only per-host aggregate results', async () => {
  const { store, request } = await runWorker({
    'www.left4craft.com': [row(200, 9), row(304, 4), row(403, 95), row(500, 3)],
    'wiki.left4craft.com': [row(429, 1), row(503, 2)],
  });
  const queries = request.mock.calls
    .filter(([url]) => String(url).includes('/graphql'))
    .map(([, init]) => JSON.parse(String(init?.body)).variables);
  expect(queries).toHaveLength(2);
  expect(queries.map((q) => q.filter.clientRequestHTTPHost).sort()).toEqual([
    'wiki.left4craft.com',
    'www.left4craft.com',
  ]);
  for (const { zone, filter } of queries) {
    expect(zone).toBe('fake-zone');
    expect(filter).toMatchObject({ requestSource: 'eyeball', clientRequestPath: '/' });
    expect(Date.parse(filter.datetime_lt) - Date.parse(filter.datetime_geq)).toBe(300000);
  }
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
  const { store } = await runWorker({});
  expect(store).toHaveBeenCalledWith(sample({ probe: 'up' }), expect.any(Number));
});

test('each additional zone uses its own analytics and a failure only affects that site', async () => {
  const { store, request } = await runWorker(
    {
      'www.left4craft.com': [],
      'wiki.left4craft.com': [],
      'l4c.link': [row(302, 12), row(404, 7), row(502, 1)],
    },
    { LINKS_ZONE_ID: 'links-zone', DOWNLOADS_ZONE_ID: 'downloads-zone' },
  );
  for (const [url, init] of request.mock.calls) {
    if (!String(url).includes('/graphql')) continue;
    const { zone, filter } = JSON.parse(String(init?.body)).variables;
    if (filter.clientRequestHTTPHost.endsWith('left4craft.com')) continue;
    expect(zone).toBe(filter.clientRequestHTTPHost === 'l4c.link' ? 'links-zone' : 'downloads-zone');
    expect(filter).not.toHaveProperty('clientRequestPath');
  }
  const quiet = { probe: 'up', traffic: { ok: 0, errors: 0 } };
  expect(store).toHaveBeenCalledWith(
    {
      version: 1,
      timestamp,
      website: quiet,
      wiki: quiet,
      links: { probe: 'up', traffic: { ok: 12, errors: 1 } },
      downloads: { probe: 'up' },
    },
    expect.any(Number),
  );
});

test('partial rollout leaves the missing zone unknown and preserves the other checks', async () => {
  const { store } = await runWorker(
    { 'left4craft.download': [] },
    { DOWNLOADS_ZONE_ID: 'downloads-zone' },
  );
  expect(store).toHaveBeenCalledWith(
    {
      ...sample({ probe: 'up' }),
      downloads: { probe: 'up', traffic: { ok: 0, errors: 0 } },
    },
    expect.any(Number),
  );
  expect(evaluateWeb('links', timestamp, sample({ probe: 'up' })).state).toBe('unknown');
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
