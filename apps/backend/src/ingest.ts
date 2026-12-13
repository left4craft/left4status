import { createHmac, timingSafeEqual } from 'node:crypto';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { Hono } from 'hono';
import { handle } from 'hono/aws-lambda';
import { heartbeat, webReport, type Beat, type WebReport } from '../../../packages/contracts';
import { emitHeartbeat } from './telemetry';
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
export function receiver(read = secret, store = save, emit = emitHeartbeat) {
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
  app.onError((e, c) => {
    logger.error('Ingestion error', { type: e.name });
    return c.body(null, 503);
  });
  return app;
}
export const handler = handle(receiver());
