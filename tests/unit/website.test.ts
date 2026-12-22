import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import { website } from '../../cloudflare/probe';
import { services, type WebService } from '../../packages/contracts';

const [main, wiki, links, downloads] = services.filter(
  (site): site is WebService => site.type === 'web',
);
const request = vi.fn<typeof fetch>();
const html = (text: string) =>
  new Response(text, { headers: { 'Content-Type': 'text/html; charset=UTF-8' } });

beforeEach(() => {
  vi.useFakeTimers();
  request.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('checks each canonical home page and handles a split title without waiting for the entire body', async () => {
  const cancel = vi.fn();
  const body = new ReadableStream({
    start(controller) {
      for (const part of ['<title data-next-head="">Left4', 'Craft — New tagline</tit', 'le>']) {
        controller.enqueue(new TextEncoder().encode(part));
      }
    },
    cancel,
  });
  request
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/html' } }))
    .mockResolvedValueOnce(html('<title>Left4Craft Wiki</title>'));
  expect(await website(main, request)).toBe('up');
  expect(cancel).toHaveBeenCalledOnce();
  expect(await website(wiki, request)).toBe('up');
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    'https://www.left4craft.com/',
    'https://wiki.left4craft.com/',
  ]);
  expect(request.mock.calls[0][1]?.redirect).toBe('manual');
  expect(console.warn).not.toHaveBeenCalled();
});

test('a transient connection error gets a fresh attempt before affecting service health', async () => {
  request
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(html('<title>Left4Craft Wiki</title>'));
  const result = website(wiki, request);
  await vi.advanceTimersByTimeAsync(999);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(await result).toBe('up');
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0][1]?.signal).not.toBe(request.mock.calls[1][1]?.signal);
  expect(console.warn).toHaveBeenCalledWith(
    'Web check failed',
    expect.objectContaining({ serviceId: 'wiki', attempt: 1, reason: 'network' }),
  );
});

test.each([
  ['server error', () => new Response(null, { status: 503 })],
  ['unexpected redirect', () => Response.redirect('https://example.invalid/')],
  ['wrong site', () => html('<title>Left4Craft Wiki</title>')],
  ['non-HTML response', () => new Response('<title>Left4Craft</title>')],
  ['error page', () => html('<title>Unavailable</title>')],
  ['late title', () => html(' '.repeat(65536) + '<title>Left4Craft</title>')],
])('rejects %s after two attempts', async (_, response) => {
  request.mockImplementation(async () => response());
  const result = website(main, request);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await result).toBe('down');
  expect(request).toHaveBeenCalledTimes(2);
});

test.each([403, 429, 200])('blocked probe (%i) is inconclusive and never retried', async (status) => {
  const headers = new Headers();
  if (status === 200) headers.set('cf-mitigated', 'challenge');
  request.mockResolvedValueOnce(new Response(null, { status, headers }));
  expect(await website(wiki, request)).toBe('blocked');
  expect(request).toHaveBeenCalledOnce();
});

test('short links must redirect to the homepage without following the redirect', async () => {
  request.mockResolvedValueOnce(Response.redirect('https://www.left4craft.com/', 302));
  expect(await website(links, request)).toBe('up');
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(
    'https://l4c.link/',
    expect.objectContaining({ redirect: 'manual' }),
  );
});

test('a redirect to an unrelated site or a generic 200 is a failed short link check', async () => {
  request
    .mockResolvedValueOnce(Response.redirect('https://example.invalid/'))
    .mockResolvedValueOnce(html('<title>Left4Craft</title>'));
  const result = website(links, request);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await result).toBe('down');
});

test('downloads checks only the index title', async () => {
  request.mockResolvedValueOnce(
    html('<title>Left4Craft Downloads</title><a href="/large.zip">File</a>'),
  );
  expect(await website(downloads, request)).toBe('up');
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith('https://left4craft.download/', expect.anything());
});
