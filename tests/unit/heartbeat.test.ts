import { expect, test, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { receiver, verify } from '../../apps/backend/src/ingest';
import { statusReply } from '../../apps/backend/src/ping';
test('Java and Node agree on HMAC encoding', () => {
  expect(
    verify(
      'The quick brown fox jumps over the lazy dog',
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
      'key',
    ),
  ).toBe(true);
});
test('only valid fresh, signed, increasing heartbeats are accepted', async () => {
  const token = 'test-key';
  const now = Date.now();
  let timestamp = 0;
  const app = receiver(
    async () => token,
    async (beat) => {
      if (beat.timestamp <= timestamp)
        throw Object.assign(new Error(), { name: 'ConditionalCheckFailedException' });
      timestamp = beat.timestamp;
    },
  );
  async function post(change: object = {}, key = token) {
    const body = JSON.stringify({
      server: 'hub',
      version: 1,
      timestamp: now,
      state: 'ready',
      players: 12,
      tps: 19.9,
      mspt: 18,
      ...change,
    });
    return (
      await app.request('/v1/heartbeat', {
        method: 'POST',
        body,
        headers: { 'X-Left4Status-Signature': createHmac('sha256', key).update(body).digest('hex') },
      })
    ).status;
  }
  expect(await post({}, 'wrong')).toBe(403);
  expect(await post({ server: 'unknown' })).toBe(400);
  expect(await post({ timestamp: now - 70000 })).toBe(400);
  expect(await post({ players: -1 })).toBe(400);
  expect(timestamp).toBe(0);
  expect(await post()).toBe(204);
  expect(await post()).toBe(409);
});
test('Left4Bot uses a dedicated key and accepts only signed readiness reports', async () => {
  const read = vi.fn(async (name: string) => (name === 'plugins/left4bot' ? 'bot-key' : 'game-key'));
  const store = vi.fn(async () => {});
  const emit = vi.fn();
  const app = receiver(read, store, emit);
  const sample = { version: 1, server: 'left4bot', state: 'ready', timestamp: Date.now() };
  async function post(extra = {}, key = 'bot-key') {
    const body = JSON.stringify({ ...sample, ...extra });
    const res = await app.request('/v1/heartbeat', {
      method: 'POST',
      body,
      headers: { 'X-Left4Status-Signature': createHmac('sha256', key).update(body).digest('hex') },
    });
    return res.status;
  }
  expect(await post({}, 'game-key')).toBe(403);
  expect(await post({ server: 'hub' })).toBe(400);
  for (const extra of [
    { timestamp: sample.timestamp - 61000 },
    { state: 'invalid' },
    { players: 0 },
    { tps: 20 },
    { mspt: 4 },
    { heapPercent: 7 },
    { backends: {} },
    { token: 'private' },
  ])
    expect(await post(extra)).toBe(400);
  expect(store).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
  expect(await post()).toBe(204);
  expect(read).toHaveBeenCalledWith('plugins/left4bot');
  expect(store).toHaveBeenCalledWith(sample, expect.any(Number));
  expect(emit).toHaveBeenCalledWith(sample, expect.any(Number));
});

test('Minecraft status response can arrive in fragments', () => {
  const body = Buffer.from(JSON.stringify({ description: 'Left4Craft', version: { name: 'Velocity' } }));
  const packet = Buffer.concat([Buffer.from([body.length + 2, 0, body.length]), body]);
  expect(statusReply(packet.subarray(0, 7))).toBeUndefined();
  expect(statusReply(packet)).toBe(true);
  expect(statusReply(Buffer.from([3, 1, 1, 1]))).toBe(false);
});

test('CloudWatch receives only committed samples with fixed dimensions', async () => {
  const { heartbeatEvent } = await import('../../apps/backend/src/telemetry');
  const events: ReturnType<typeof heartbeatEvent>[] = [];
  let committed = false;
  const app = receiver(
    async () => 'test',
    async () => {
      if (committed) throw Object.assign(new Error(), { name: 'ConditionalCheckFailedException' });
      committed = true;
    },
    (beat, now) => events.push(heartbeatEvent(beat, now)),
  );
  async function send(extra: object, token = 'test') {
    const body = JSON.stringify({
      server: 'proxy',
      version: 1,
      timestamp: Date.now(),
      state: 'ready',
      players: 0,
      heapPercent: 54.5,
      backends: { hub: false },
      ...extra,
    });
    return (
      await app.request('/v1/heartbeat', {
        method: 'POST',
        body,
        headers: { 'X-Left4Status-Signature': createHmac('sha256', token).update(body).digest('hex') },
      })
    ).status;
  }
  expect(await send({}, 'wrong')).toBe(403);
  for (const extra of [
    { heapPercent: 101 },
    { backends: { stranger: true } },
    { tps: 20 },
    { log: 'chat' },
  ])
    expect(await send(extra)).toBe(400);
  expect(events).toHaveLength(0);
  expect(await send({})).toBe(204);
  expect(await send({})).toBe(409);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    Server: 'proxy',
    Ready: 1,
    Players: 0,
    HeapUsed: 54.5,
    backends: { hub: false },
    _aws: {
      CloudWatchMetrics: [
        {
          Namespace: 'Left4Status',
          Dimensions: [['Server']],
          Metrics: [
            { Name: 'Ready', Unit: 'Count' },
            { Name: 'HeapUsed', Unit: 'Percent' },
            { Name: 'Players', Unit: 'Count' },
          ],
        },
      ],
    },
  });
  const paper = { server: 'hub', version: 1, timestamp: 1, players: 1, tps: 20, mspt: 8 } as const;
  expect(heartbeatEvent({ ...paper, state: 'ready' }, 2)).toMatchObject({
    TPS: 20,
    MSPT: 8,
    _aws: { Timestamp: 2 },
  });
  const stopped = heartbeatEvent({ ...paper, state: 'stopped' }, 3);
  expect(stopped).toHaveProperty('Ready', 0);
  expect(stopped).not.toHaveProperty('TPS');
  expect(stopped).not.toHaveProperty('Players');
});
