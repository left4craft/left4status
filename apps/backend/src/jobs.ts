import { timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { TransactWriteCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { db, get, incidents, key, logger, query, secret, table } from './db';

// Private checks on scheduled jobs. Which jobs exist, their tokens and the alert webhook are only
// in the `jobs` parameter. Results are never part of the public snapshot, history or incidents.
const schema = z
  .object({
    webhook: z.url({ protocol: /^https$/ }),
    jobs: z.record(
      z.string().regex(/^[a-z0-9-]{1,40}$/),
      z
        .object({
          name: z.string().min(1).max(80),
          token: z.string().regex(/^[0-9a-f]{64}$/),
          hours: z.number().positive().max(1000),
        })
        .strict(),
    ),
  })
  .strict();
export type Jobs = z.infer<typeof schema>['jobs'];
export type Result = 'succeeded' | 'failed';
export type Mark = { id: string; result: Result; at: number };
type State = Record<string, { status: 'ok' | 'failed' | 'late'; first: number }>;

export function parseJobs(text: string) {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    // The original error can quote the parameter, which holds secrets.
    throw new Error('Invalid jobs parameter');
  }
}

export function findJob(jobs: Jobs, token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return;
  return Object.keys(jobs).find((id) =>
    timingSafeEqual(Buffer.from(jobs[id].token), Buffer.from(token)),
  );
}

export function evaluateJobs(jobs: Jobs, marks: Mark[], previous: State, now: number) {
  const state: State = {};
  const messages: string[] = [];
  let alert = false;
  for (const [id, job] of Object.entries(jobs)) {
    const last = (result: Result) => marks.find((m) => m.id === id && m.result === result)?.at ?? 0;
    const before = previous[id] ?? { status: 'ok', first: now };
    // A job that has never succeeded is due one full window after it was first configured.
    const due = Math.max(last('succeeded'), before.first) + job.hours * 3600000;
    const status = now > due ? 'late' : last('failed') > last('succeeded') ? 'failed' : 'ok';
    state[id] = { status, first: before.first };
    if (status === before.status) continue;
    if (status === 'ok') messages.push(`✅ **${job.name}** recovered.`);
    else {
      alert = true;
      messages.push(
        status === 'failed'
          ? `🚨 **${job.name}** failed. Check its logs.`
          : `🚨 **${job.name}** has not succeeded in the last ${job.hours} hours. Check that it is running.`,
      );
    }
  }
  return { state, alert, message: messages.join('\n') };
}

export async function checkJobs(now: number, read = secret) {
  let text: string;
  try {
    text = await read('jobs');
  } catch (err) {
    if ((err as Error).name === 'ParameterNotFound') return; // Not in use
    throw err;
  }
  const { jobs } = parseJobs(text);
  const [previous, marks] = await Promise.all([
    get<{ at: number; state: State }>('jobs'),
    query<Mark>(table, 'job'),
  ]);
  const { state, alert, message } = evaluateJobs(jobs, marks, previous?.state ?? {}, now);
  if (isDeepStrictEqual(state, previous?.state)) return;
  const updates: TransactWriteCommandInput['TransactItems'] = [
    {
      Put: {
        TableName: table,
        Item: { ...key('jobs'), value: { at: now, state } },
        // Overlapping runs must not announce the same change twice.
        ConditionExpression: previous ? '#v.#at = :previous' : 'attribute_not_exists(pk)',
        ...(previous && {
          ExpressionAttributeNames: { '#v': 'value', '#at': 'at' },
          ExpressionAttributeValues: { ':previous': previous.at },
        }),
      },
    },
  ];
  if (message)
    updates.push({
      Put: { TableName: incidents, Item: { ...key('private', String(now)), message, alert } },
    });
  await db.send(new TransactWriteCommand({ TransactItems: updates }));
  if (message) logger.info('Job state changed');
}
