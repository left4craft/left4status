import type { DynamoDBStreamEvent, Handler } from 'aws-lambda';
import { secret, logger, db, incidents } from './db';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { parseJobs } from './jobs';

const statusRole = '701904205144653886';

async function send(webhook: string, payload: object) {
  let url: URL;
  try {
    url = new URL(webhook);
  } catch {
    throw new Error('Invalid Discord webhook URL');
  }
  // Wait for Discord to confirm the message before recording delivery.
  url.searchParams.set('wait', 'true');
  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => null);
  await res?.body?.cancel().catch(() => {});
  if (!res?.ok) {
    logger.error('Webhook delivery failed', { status: res?.status });
    throw new Error('Discord unavailable');
  }
}

async function post(lookup: typeof secret, message: string, kind: 'update' | 'test') {
  await send(await lookup('discord'), {
    ...(kind === 'update' ? { content: `<@&${statusRole}>` } : {}),
    allowed_mentions: { parse: [], roles: kind === 'update' ? [statusRole] : [] },
    embeds: [
      {
        title: 'Left4Craft status update',
        description: message.slice(0, 3900),
        url: process.env.STATUS_URL,
        color: 0x48bb95,
        timestamp: new Date().toISOString(),
      },
    ],
  });
}

// Problems mention everyone in the private channel. Recoveries mention nobody.
async function postPrivate(lookup: typeof secret, message: string, alert: boolean) {
  await send(parseJobs(await lookup('jobs')).webhook, {
    content: ((alert ? '@everyone\n' : '') + message).slice(0, 2000),
    allowed_mentions: { parse: alert ? ['everyone'] : [] },
  });
}

export const deliver =
  (lookup = secret): Handler<DynamoDBStreamEvent | { test: 'discord' }, void> =>
  async (event) => {
    if ('test' in event) {
      if (event.test !== 'discord') throw new Error('Unknown notification test');
      if (process.env.ALERTS !== 'true') throw new Error('Discord alerts are disabled');
      return post(lookup, 'Test notification. No service status has changed.', 'test');
    }
    for (const record of event.Records) {
      const row = record.dynamodb?.NewImage;
      const pk = row?.pk.S;
      if (record.eventName !== 'INSERT' || !row?.message?.S) continue;
      // The switch only covers public updates. Private alerts are on when they are configured.
      if (pk !== 'private' && (pk !== 'events' || process.env.ALERTS !== 'true')) continue;
      const Key = { pk, sk: row.sk.S! };
      // Lease delivery for retries. A failed delivery becomes eligible again after 30s.
      const now = Date.now();
      try {
        await db.send(
          new UpdateCommand({
            TableName: incidents,
            Key,
            UpdateExpression: 'SET leaseUntil=:until',
            ConditionExpression:
              'attribute_not_exists(sentAt) AND (attribute_not_exists(leaseUntil) OR leaseUntil<:now)',
            ExpressionAttributeValues: { ':until': now + 30000, ':now': now },
            ReturnValuesOnConditionCheckFailure: 'ALL_OLD',
          }),
        );
      } catch (err) {
        const e = err as { name: string; Item?: Record<string, unknown> };
        if (e.name === 'ConditionalCheckFailedException' && e.Item?.sentAt) continue;
        throw err;
      }
      if (pk === 'private') await postPrivate(lookup, row.message.S, row.alert?.BOOL === true);
      else await post(lookup, row.message.S, 'update');
      await db.send(
        new UpdateCommand({
          TableName: incidents,
          Key,
          UpdateExpression: 'SET sentAt=:now',
          ExpressionAttributeValues: { ':now': Date.now() },
        }),
      );
    }
  };

export const handler = deliver();
