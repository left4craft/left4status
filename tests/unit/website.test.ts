import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import { website } from '../../apps/backend/src/website';
import { services, type WebService } from '../../packages/contracts';
import { logger } from '../../apps/backend/src/db';

const [main, wiki] = services.filter((site): site is WebService => site.type === 'web');
const request = vi.fn<typeof fetch>();
const html = (text: string) =>
  new Response(text, { headers: { 'Content-Type': 'text/html; charset=UTF-8' } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', request.mockReset());
  vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
  expect(await website(main)).toBe(true);
  expect(cancel).toHaveBeenCalledOnce();
  expect(await website(wiki)).toBe(true);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    'https://www.left4craft.org/',
    'https://wiki.left4craft.org/',
  ]);
  expect(request.mock.calls[0][1]?.redirect).toBe('manual');
  expect(logger.warn).not.toHaveBeenCalled();
});

test('a transient connection error gets a fresh attempt before affecting service health', async () => {
  request
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(html('<title>Left4Craft Wiki</title>'));
  const result = website(wiki);
  await vi.advanceTimersByTimeAsync(999);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(await result).toBe(true);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0][1]?.signal).not.toBe(request.mock.calls[1][1]?.signal);
  expect(logger.warn).toHaveBeenCalledWith(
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
  const result = website(main);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await result).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
});

test.each([403, 429, 200])('blocked probe (%i) is inconclusive and never retried', async (status) => {
  const headers = new Headers();
  if (status === 200) headers.set('cf-mitigated', 'challenge');
  request.mockResolvedValueOnce(new Response(null, { status, headers }));
  expect(await website(wiki)).toBe('blocked');
  expect(request).toHaveBeenCalledOnce();
});
