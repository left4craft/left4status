import { createHmac, timingSafeEqual } from 'node:crypto';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { Hono } from 'hono';
import { handle } from 'hono/aws-lambda';
import { heartbeat, webReport, type Beat, type WebReport } from '../../../packages/contracts';
import { emitHeartbeat } from './telemetry';
import { findJob, parseJobs, type Mark } from './jobs';
import { table, db, secret, key, logger } from './db';

export function verify(body: string, signature: string, token: string) {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  return timingSafeEqual(
    createHmac('sha256', token).update(body, 'utf8').digest(),
    Buffer.from(signature, 'hex'),
  );
}
async function save(beat: Beat | WebReport, now: number) {
  const destination = 'server' in beat ? key('beat', beat.server) : key('web');
  await db.send(
    new PutCommand({
      TableName: table,
      Item: { ...destination, value: { ...beat, received: now } },
      ConditionExpression: 'attribute_not_exists(pk) OR #value.#ts < :ts',
      ExpressionAttributeNames: { '#value': 'value', '#ts': 'timestamp' },
      ExpressionAttributeValues: { ':ts': beat.timestamp },
    }),
  );
}
async function saveMark(mark: Mark) {
  await db.send(
    new PutCommand({
      TableName: table,
      Item: { ...key('job', mark.id + '#' + mark.result), value: mark },
    }),
  );
}
export function receiver(read = secret, store = save, emit = emitHeartbeat, storeMark = saveMark) {
  const app = new Hono();
  app.on('POST', ['/v1/heartbeat', '/v1/web'], async (c) => {
    const body = await c.req.text();
    if (body.length > 4096) return c.body(null, 413);
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      return c.body(null, 400);
    }
    const web = c.req.path === '/v1/web';
    const parsed = (web ? webReport : heartbeat).safeParse(json);
    const now = Date.now();
    if (!parsed.success) return c.body(null, 400);
    const age = now - parsed.data.timestamp;
    if (web ? age < -15000 || age > 90000 : Math.abs(age) > 60000) return c.body(null, 400);
    const beat = parsed.data;
    const signature = c.req.header('X-Left4Status-Signature') ?? '';
    const parameter = 'server' in beat ? 'plugins/' + beat.server : 'cloudflare';
    if (!signature || !verify(body, signature, await read(parameter))) return c.body(null, 403);
    try {
      await store(beat, now);
    } catch (err) {
      if ((err as Error).name === 'ConditionalCheckFailedException') return c.body(null, 409);
      throw err;
    }
    if ('server' in beat) emit(beat, now);
    return c.body(null, 204);
  });
  // POST only, so link previews and crawlers cannot report a result.
  app.post('/v1/jobs/:token/:result?', async (c) => {
    const { token, result } = c.req.param();
    if (!/^[0-9a-f]{64}$/.test(token) || (result && result !== 'fail')) return c.body(null, 404);
    const id = findJob(parseJobs(await read('jobs')).jobs, token);
    if (!id) return c.body(null, 404);
    await storeMark({ id, result: result ? 'failed' : 'succeeded', at: Date.now() });
    return c.body(null, 204);
  });
  app.onError((e, c) => {
    logger.error('Ingestion error', { type: e.name });
    return c.body(null, 503);
  });
  return app;
}
export const handler = handle(receiver());
