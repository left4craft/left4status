import { expect, test, vi, afterEach } from 'vitest';
import type { Context } from 'aws-lambda';
import { deliver } from '../../apps/backend/src/notify';
import { db } from '../../apps/backend/src/db';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test('a console test respects the alerts switch and posts a fixed test message without writing an incident', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  vi.stubGlobal('fetch', request);
  const write = vi.spyOn(db, 'send').mockImplementation(() => {
    throw new Error('Unexpected database operation');
  });
  const lookup = vi.fn(async () => 'https://example.invalid/webhook?thread_id=123');
  const notify = deliver(lookup);
  const send = () => notify({ test: 'discord' }, {} as Context, () => {});
  vi.stubEnv('ALERTS', 'false');
  await expect(send()).rejects.toThrow('disabled');
  expect(lookup).not.toHaveBeenCalled();
  vi.stubEnv('ALERTS', 'true');
  vi.stubEnv('STATUS_URL', 'https://status.left4craft.com/');
  await send();
  expect(lookup).toHaveBeenCalledWith('discord');
  expect(request).toHaveBeenCalledOnce();
  const [url, options] = request.mock.calls[0];
  expect(String(url)).toBe('https://example.invalid/webhook?thread_id=123&wait=true');
  expect(options?.method).toBe('POST');
  const payload = JSON.parse(String(options?.body));
  expect(payload).not.toHaveProperty('content');
  expect(payload).toMatchObject({
    allowed_mentions: { parse: [], roles: [] },
    embeds: [
      {
        description: expect.stringContaining('Test notification'),
        url: 'https://status.left4craft.com/',
      },
    ],
  });
  expect(write).not.toHaveBeenCalled();
});
