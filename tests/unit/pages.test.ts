import { afterEach, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { get, query } from '../../apps/backend/src/db';
import { freshness, services } from '../../packages/contracts';

vi.mock('../../apps/backend/src/db', () => ({
  metrics: 'metrics',
  table: 'state',
  incidents: 'incidents',
  get: vi.fn(),
  query: vi.fn(),
  logger: { error: vi.fn() },
}));

const now = Date.UTC(2026, 11, 12, 21);
const healthy = {
  at: now,
  services: services.map((s) => ({ id: s.id, state: 'online', reason: 'Operational', since: now })),
};
const template = readFileSync('apps/web/index.html', 'utf8');
async function setup() {
  vi.resetModules();
  vi.stubGlobal('__STATUS_HTML__', template);
  vi.useFakeTimers().setSystemTime(now);
  vi.mocked(get).mockResolvedValue(healthy);
  vi.mocked(query).mockResolvedValue([]);
  return (await import('../../apps/backend/src/api')).app;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetAllMocks();
});

test('overview and deep links reuse public data without caching past the freshness deadline', async () => {
  const app = await setup();
  const response = await app.request('/pages');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('s-maxage=15');
  const html = await response.text();
  expect(html).toContain('All systems operational');
  expect(html).toContain('rel="canonical" href="https://status.left4craft.com/"');
  expect(html).toContain('property="og:url" content="https://status.left4craft.com/"');
  const organization = JSON.parse(
    html.match(/<script type="application\/ld\+json">(.+?)<\/script>/s)![1],
  );
  expect(organization).toMatchObject({ '@type': 'Organization', name: 'Left4Craft' });
  expect(html).toContain('id="status-data"');
  expect(html).not.toContain('Checking services');
  expect(html).not.toContain('static fallback');
  vi.advanceTimersByTime(10000);
  const detail = await app.request('/pages/services/wiki/');
  expect(detail.headers.get('cache-control')).toContain('s-maxage=5');
  const detailHtml = await detail.text();
  expect(detailHtml).toContain('<title>Wiki · Left4Craft Status</title>');
  expect(detailHtml).toContain('rel="canonical" href="https://status.left4craft.com/services/wiki/"');
  expect(detailHtml).toMatch(/name="description"\s+content="[^"]*Wiki/);
  expect(detailHtml).toContain('property="og:title" content="Wiki · Left4Craft Status"');
  expect(detailHtml).toContain(
    'property="og:url" content="https://status.left4craft.com/services/wiki/"',
  );
  expect(detailHtml).toContain('href="/services/partygames/"');
  expect(await (await app.request('/pages/services/wiki/index.html')).text()).not.toContain(
    'data-service="partygames"',
  );
  expect((await app.request('/pages/services/invalid')).status).toBe(404);
  expect(get).toHaveBeenCalledOnce();
  expect(query).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(freshness - 11000);
  const near = await app.request('/pages/');
  expect(near.headers.get('cache-control')).toContain('s-maxage=1');
  vi.advanceTimersByTime(1000);
  const stale = await app.request('/pages/index.html');
  expect(stale.headers.get('cache-control')).toBe('no-store');
  expect(await stale.text()).toContain('Status unavailable');
});

test('notice text stays inert and a failed history read preserves the live snapshot', async () => {
  const app = await setup();
  const title = '</script><script>bad()</script> $&';
  vi.mocked(query).mockImplementation(async (_, key) => {
    if (key === 'days') throw new Error('offline');
    return key === 'events' ? [{ title, ids: ['hub'], kind: 'incident', start: now }] : [];
  });
  const html = await (await app.request('/pages/')).text();
  expect(html).toContain('All systems operational');
  expect(html).toContain('Some history or notices');
  expect(html).not.toContain('<script>bad()');
  const data = JSON.parse(html.match(/id="status-data" type="application\/json">(.+?)<\/script>/)![1]);
  expect(data.events[0].title).toBe(title);
});

test('snapshot read failures serve an uncached unavailable page and retry on the next request', async () => {
  const app = await setup();
  vi.mocked(get)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ ...healthy, at: Date.now() });
  const first = await app.request('/pages');
  expect(first.headers.get('cache-control')).toBe('no-store');
  expect(await first.text()).toContain('Status unavailable');
  expect(await (await app.request('/pages')).text()).toContain('All systems operational');
});
