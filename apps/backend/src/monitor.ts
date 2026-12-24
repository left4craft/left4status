import { TransactWriteCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import {
  date,
  services,
  DAY,
  type Reading,
  type WebReport,
  type Notice,
  type Day,
  type Snapshot,
} from '../../../packages/contracts';
import {
  aggregate,
  changes,
  evaluate,
  publicStatus,
  stillDown,
  updating,
  type Evaluation,
} from '../../../packages/health';
import { minecraft } from '../../../config/services';
import { get, query, table, metrics, incidents, key, db, logger } from './db';
import { ping } from './ping';
import { checkJobs } from './jobs';

type Daily = Record<string, Day>;
export async function handler() {
  const started = Date.now();
  // Neither check may stop the other. Report the first failure once both have finished.
  const results = await Promise.allSettled([checkServices(started), checkJobs(started)]);
  for (const r of results) if (r.status === 'rejected') throw r.reason;
}
async function checkServices(started: number) {
  const minute = Math.floor(started / 60000);
  const at = minute * 60000;
  const today = date(at);
  const [previous, daily, notices, readings, proxy, web] = await Promise.all([
    get<Evaluation>('evaluation'),
    get<Daily>('days', today, metrics),
    query<Notice>(incidents, 'manual', String(at - DAY * 90)),
    Promise.all(
      services
        .filter((s) => s.type !== 'web')
        .map(async (s) => [s.id, await get<Reading>('beat', s.id)] as const),
    ),
    ping(minecraft.host, minecraft.port),
    get<WebReport>('web'),
  ]);
  if (previous && previous.at >= at) return;
  const now = started;
  const current = evaluate({
    at: now,
    beats: Object.fromEntries(readings),
    checks: { proxy },
    web,
    previous,
    notices,
  });
  const summary: Snapshot = { at: now, services: current.services.map(publicStatus) };
  const updates: TransactWriteCommandInput['TransactItems'] = [];
  const counts = daily ?? {};
  // Daily updates restart these. That is not an outage, and a server that stays down is caught below.
  const restarting = (id: string) => updating(at) && services.find((s) => s.id === id)!.type !== 'web';
  for (const s of current.services) {
    const d = (counts[s.id] ??= { date: today, counts: {} });
    const counted = restarting(s.id) && s.state === 'offline' ? 'maintenance' : s.state;
    d.counts[counted] = (d.counts[counted] ?? 0) + 1;
    if (minute % 5 === 4 && s.buffer.length) {
      // Keep each chunk small, even with 90 days of samples.
      const hour = new Date(at).toISOString().slice(0, 13);
      updates.push({
        Update: {
          TableName: metrics,
          Key: key('points#' + s.id, hour),
          UpdateExpression: 'SET #v=list_append(if_not_exists(#v,:empty),:p),expires=:exp',
          ExpressionAttributeNames: { '#v': 'value' },
          ExpressionAttributeValues: {
            ':empty': [],
            ':p': [aggregate(s.buffer, at)],
            ':exp': Math.floor((at + 91 * DAY) / 1000),
          },
        },
      });
    }
  }
  updates.push(
    {
      Put: {
        TableName: table,
        Item: { ...key('evaluation'), value: current },
        ConditionExpression: previous ? '#v.#at = :previous' : 'attribute_not_exists(pk)',
        ...(previous
          ? {
              ExpressionAttributeNames: { '#v': 'value', '#at': 'at' },
              ExpressionAttributeValues: { ':previous': previous.at },
            }
          : {}),
      },
    },
    { Put: { TableName: table, Item: { ...key('public'), value: summary } } },
    { Put: { TableName: metrics, Item: { ...key('days', today), value: counts } } },
  );
  const changed = changes(previous, current);
  if (changed.length) {
    const descriptions = changed.map(
      (s) => services.find((d) => d.id === s.id)!.name + ' — ' + s.reason,
    );
    const event: Notice = {
      kind: 'incident',
      ids: changed.map((s) => s.id),
      start: now,
      title: descriptions.join(' · '),
    };
    updates.push({
      Put: {
        TableName: incidents,
        Item: {
          ...key('events', String(at)),
          value: event,
          ...(!changed.every((s) => restarting(s.id)) && { message: event.title }),
        },
      },
    });
  }
  const down = stillDown(previous, current).map((s) => services.find((d) => d.id === s.id)!.name);
  if (down.length)
    updates.push({
      Put: {
        TableName: incidents,
        Item: {
          ...key('private', `down-${at}`),
          message: `🚨 **${down.join(', ')}** down for 45 minutes.`,
          alert: true,
        },
      },
    });
  await db.send(new TransactWriteCommand({ TransactItems: updates }));
  for (const service of changed) {
    logger.info('Service state changed', {
      server: service.id,
      previous: previous?.services.find((s) => s.id === service.id)?.reported,
      state: service.reported,
    });
  }
  logger.info('Evaluated services', { changes: changed.length, minute });
}
