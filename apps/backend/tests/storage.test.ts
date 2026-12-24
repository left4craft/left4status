import { test, expect, vi } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { SSMClient } from '@aws-sdk/client-ssm';
import { createHmac } from 'node:crypto';

vi.mock('../src/ping', () => ({ ping: async () => true }));
test('signed heartbeat -> transactions -> history, metrics and incident read API', async () => {
  const prefix = 'test' + Date.now();
  Object.assign(process.env, {
    AWS_REGION: 'ca-central-1',
    AWS_ACCESS_KEY_ID: 'local',
    AWS_SECRET_ACCESS_KEY: 'local',
    AWS_ENDPOINT_URL_DYNAMODB: 'http://127.0.0.1:8765',
    TABLE: prefix + 'state',
    METRICS: prefix + 'metrics',
    INCIDENTS: prefix + 'incidents',
  });
  const { db, metrics, table, incidents } = await import('../src/db');
  for (const TableName of [table, metrics, incidents]) {
    await db.send(
      new CreateTableCommand({
        TableName,
        BillingMode: 'PAY_PER_REQUEST',
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
        ],
      }),
    );
  }
  const { receiver } = await import('../src/ingest');
  const { handler } = await import('../src/monitor');
  const { app } = await import('../src/api');
  const token = 'c'.repeat(64);
  const jobs = JSON.stringify({
    webhook: 'https://example.invalid/private',
    jobs: { report: { name: 'Example job', token, hours: 10 } },
  });
  // Checks are optional, so the monitor first runs without the parameter.
  const parameter = vi
    .spyOn(SSMClient.prototype, 'send')
    .mockRejectedValue(Object.assign(new Error(), { name: 'ParameterNotFound' }));
  // Noon, because outages during the daily update window are counted differently.
  let time = Date.parse(new Date().toISOString().slice(0, 10) + 'T12:00:00Z');
  vi.spyOn(Date, 'now').mockImplementation(() => time);
  const ingest = receiver(async () => 'local-test');
  async function heartbeat(state: string, server = 'hub') {
    const body = JSON.stringify({
      server,
      state,
      version: 1,
      timestamp: time,
      ...(server === 'hub' && { players: 1, tps: 20, mspt: 11, heapPercent: 75 }),
    });
    const res = await ingest.request('/v1/heartbeat', {
      method: 'POST',
      body,
      headers: {
        'X-Left4Status-Signature': createHmac('sha256', 'local-test').update(body).digest('hex'),
      },
    });
    return res.status;
  }
  async function report() {
    const body = JSON.stringify({
      version: 1,
      timestamp: time,
      website: { probe: 'up' },
      wiki: { probe: 'blocked' },
      links: { probe: 'up' },
      downloads: { probe: 'up' },
    });
    return (
      await ingest.request('/v1/web', {
        method: 'POST',
        body,
        headers: {
          'X-Left4Status-Signature': createHmac('sha256', 'local-test').update(body).digest('hex'),
        },
      })
    ).status;
  }
  try {
    for (let i = 0; i < 7; i++) {
      expect(await report()).toBe(204);
      expect(await report()).toBe(409);
      expect(await heartbeat(i < 5 ? 'ready' : 'stopped')).toBe(204);
      expect(await heartbeat('ready')).toBe(409);
      if (i < 4) {
        expect(await heartbeat('ready', 'left4bot')).toBe(204);
        expect(await heartbeat('ready', 'left4bot')).toBe(409);
      }
      await handler();
      await handler();
      if (i === 0) {
        const response = await app.request('/v1/services/hub');
        const { service } = await response.json();
        expect(service.players).toBe(1);
        expect(service).not.toHaveProperty('heapPercent');
      }
      time += 60000;
    }
    async function read(path: string) {
      const r = await app.request('/v1/' + path);
      expect(r.status).toBe(200);
      return r.json();
    }
    expect((await read('services/hub')).service.state).toBe('offline');
    expect((await read('services/website')).service.state).toBe('online');
    expect((await read('services/wiki')).service.state).toBe('unknown');
    expect((await read('services/links')).service.state).toBe('online');
    expect((await read('services/downloads')).service.state).toBe('online');
    const bot = (await read('services/left4bot')).service;
    expect(bot).toMatchObject({ state: 'offline', reason: 'Heartbeat missing' });
    expect(Object.keys(bot).sort()).toEqual(['id', 'reason', 'since', 'state']);
    expect((await app.request('/v1/metrics/left4bot')).status).toBe(400);
    expect((await read('status')).services.length).toBeGreaterThan(4);
    expect((await read('incidents'))[0].ids).toEqual(['hub', 'left4bot']);
    expect((await read('metrics/hub'))[0].slice(1)).toEqual([1, 20, 11]);
    const history = await read('history');
    expect(history.left4bot[0].counts.offline).toBe(1);
    expect(
      history.hub.reduce(
        (sum: number, d: { counts: { online: number } }) => sum + (d.counts.online ?? 0),
        0,
      ),
    ).toBe(5);
    expect(
      (await db.send(new GetCommand({ TableName: table, Key: { pk: 'public', sk: 'current' } }))).Item
        ?.value.services[0],
    ).not.toHaveProperty('buffer');
    parameter.mockResolvedValue({ Parameter: { Value: jobs } } as never);
    const stored = async (pk: string) =>
      (
        await db.send(
          new QueryCommand({
            TableName: incidents,
            KeyConditionExpression: 'pk = :pk',
            ExpressionAttributeValues: { ':pk': pk },
          }),
        )
      ).Items!;
    const publicBefore = [await read('status'), await read('incidents')];
    const jobIngest = receiver(async () => jobs);
    const reportJob = (path: string) => jobIngest.request('/v1/jobs/' + path, { method: 'POST' });
    const { checkJobs } = await import('../src/jobs');
    expect((await reportJob(token)).status).toBe(204);
    await checkJobs(time);
    expect(await stored('private')).toEqual([]);
    time += 60000;
    expect((await reportJob(token + '/fail')).status).toBe(204);
    // Overlapping runs announce a change once.
    const runs = await Promise.allSettled([checkJobs(time), checkJobs(time + 1)]);
    expect(runs.some((r) => r.status === 'fulfilled')).toBe(true);
    await checkJobs(time + 2);
    expect(await stored('private')).toMatchObject([{ alert: true }]);
    time += 60000;
    await reportJob(token);
    await checkJobs(time);
    const alerts = await stored('private');
    expect(alerts.map((a) => a.alert)).toEqual([true, false]);
    expect([await read('status'), await read('incidents')]).toEqual(publicBefore);
    expect(JSON.stringify(publicBefore)).not.toContain('report');

    const { deliver } = await import('../src/notify');
    const fakeDiscord = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fakeDiscord);
    const stream = {
      Records: [
        {
          eventName: 'INSERT' as const,
          dynamodb: {
            NewImage: {
              pk: { S: 'events' },
              sk: { S: String(time - 60000) },
              message: { S: 'Hub stopped' },
            },
          },
        },
      ],
    };
    const notify = deliver(async () => 'https://example.invalid/discord');
    const send = () => notify(stream, {} as import('aws-lambda').Context, () => {});
    await send();
    expect(fakeDiscord).not.toHaveBeenCalled();
    vi.stubEnv('ALERTS', 'true');
    await send();
    await send();
    expect(fakeDiscord).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(fakeDiscord.mock.calls[0][1]?.body));
    expect(payload.content).toBe('<@&701904205144653886>');
    expect(payload.allowed_mentions).toEqual({ parse: [], roles: ['701904205144653886'] });

    // Private alerts go only to their own webhook, whatever the public switch says.
    vi.stubEnv('ALERTS', 'false');
    fakeDiscord.mockClear();
    const sendPrivate = deliver(async (name) => {
      expect(name).toBe('jobs');
      return jobs;
    });
    for (const { sk, message, alert } of [...alerts, alerts[0]])
      await sendPrivate(
        {
          Records: [
            {
              eventName: 'INSERT',
              dynamodb: {
                NewImage: {
                  pk: { S: 'private' },
                  sk: { S: sk },
                  message: { S: message },
                  alert: { BOOL: alert },
                },
              },
            },
          ],
        },
        {} as import('aws-lambda').Context,
        () => {},
      );
    const calls = fakeDiscord.mock.calls.map(([url, init]) => ({
      url: String(url),
      ...JSON.parse(String(init?.body)),
    }));
    expect(calls).toEqual([
      {
        url: 'https://example.invalid/private?wait=true',
        content: '@everyone\n🚨 **Example job** failed. Check its logs.',
        allowed_mentions: { parse: ['everyone'] },
      },
      {
        url: 'https://example.invalid/private?wait=true',
        content: '✅ **Example job** recovered.',
        allowed_mentions: { parse: [] },
      },
    ]);

    // A broken private configuration is reported, but never stops the public evaluation.
    time += 600000; // Past the parameter cache
    parameter.mockResolvedValue({ Parameter: { Value: '{"webhook":"private"}' } } as never);
    await expect(handler()).rejects.toThrow(/^Invalid jobs parameter$/);
    expect((await read('status')).at).toBe(time);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    db.destroy();
  }
}, 30000);
