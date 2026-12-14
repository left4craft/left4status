import { Hono } from 'hono';
import { handle } from 'hono/aws-lambda';
import { isMinecraft } from '../../../config/services';
import {
  date,
  DAY,
  services,
  type Day,
  type History,
  type Snapshot,
  type Notice,
  type Point,
} from '../../../packages/contracts';
import { metrics, get, query, incidents, logger, table } from './db';
import { pages } from './pages';

// Replaced by the bundler with the HTML built alongside this Lambda.
declare const __STATUS_HTML__: string;

export const app = new Hono();
app.use('*', async (c, next) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Cache-Control', 'public, max-age=15');
  await next();
});
const status = async (signal?: AbortSignal) =>
  (await get<Snapshot>('public', 'current', table, signal)) ?? { at: 0, services: [] };
app.get('/v1/status', async (c) => c.json(await status()));
app.get('/v1/services/:id', async (c) => {
  const snapshot = await get<Snapshot>('public');
  const service = snapshot?.services.find((s) => s.id === c.req.param('id'));
  return service ? c.json({ at: snapshot?.at, service }) : c.notFound();
});
async function history(signal?: AbortSignal) {
  const days = await query<Record<string, Day>>(
    metrics,
    'days',
    date(Date.now() - 89 * DAY),
    90,
    signal,
  );
  const result: History = {};
  for (const s of services)
    result[s.id] = days
      .map((d) => d[s.id])
      .filter(Boolean)
      .reverse();
  return result;
}
app.get('/v1/history', async (c) => {
  c.header('Cache-Control', 'public, max-age=240');
  return c.json(await history());
});
app.get('/v1/metrics/:id', async (c) => {
  const id = c.req.param('id');
  const days = Number(c.req.query('days') ?? 1);
  if (![1, 7, 30, 90].includes(days) || !services.some((s) => s.id === id && isMinecraft(s)))
    return c.body(null, 400);
  const start = Date.now() - DAY * days;
  const chunks = await query<Point[]>(
    metrics,
    'points#' + id,
    new Date(start).toISOString().slice(0, 13),
    days * 24 + 1,
  );
  c.header('Cache-Control', 'public, max-age=240');
  return c.json(
    chunks
      .reverse()
      .flat()
      .filter((p) => p[0] >= start),
  );
});
const maintenance = async (signal?: AbortSignal) =>
  (await query<Notice>(incidents, 'manual', String(Date.now() - 90 * DAY), 1000, signal)).filter(
    (n) => n.end! > Date.now(),
  );
const events = (signal?: AbortSignal) => query<Notice>(incidents, 'events', '', 30, signal);
app.get('/v1/maintenance', async (c) => c.json(await maintenance()));
app.get('/v1/incidents', async (c) => c.json(await events()));

const page = pages(
  () => __STATUS_HTML__,
  async () => {
    // A missing timeline must not prevent the current state from reaching the browser.
    const signal = AbortSignal.timeout(2500);
    const [current, days, recent, planned] = await Promise.allSettled([
      status(signal),
      history(signal),
      events(signal),
      maintenance(signal),
    ]);
    if (current.status === 'rejected') logger.error('Status page snapshot unavailable');
    return {
      now: Date.now(),
      snapshot: current.status === 'fulfilled' ? current.value : { at: 0, services: [] },
      history: days.status === 'fulfilled' ? days.value : undefined,
      events: recent.status === 'fulfilled' ? recent.value : undefined,
      planned: planned.status === 'fulfilled' ? planned.value : undefined,
    };
  },
);
app.get('/pages', page);
app.get('/pages/*', page);
app.onError((err, c) => {
  logger.error('Public read failed', { type: err.name });
  return c.body(null, 503);
});
export const handler = handle(app);
