import { Hono } from 'hono';
import { handle } from 'hono/aws-lambda';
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
import { metrics, get, query, incidents, logger } from './db';
export const app = new Hono();
app.use('*', async (c, next) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Cache-Control', 'public, max-age=15');
  await next();
});
app.get('/v1/status', async (c) => c.json((await get<Snapshot>('public')) ?? { at: 0, services: [] }));
app.get('/v1/services/:id', async (c) => {
  const snapshot = await get<Snapshot>('public');
  const service = snapshot?.services.find((s) => s.id === c.req.param('id'));
  return service ? c.json({ at: snapshot?.at, service }) : c.notFound();
});
app.get('/v1/history', async (c) => {
  const days = await query<Record<string, Day>>(metrics, 'days', date(Date.now() - 89 * DAY), 90);
  const result: History = {};
  for (const s of services)
    result[s.id] = days
      .map((d) => d[s.id])
      .filter(Boolean)
      .reverse();
  c.header('Cache-Control', 'public, max-age=240');
  return c.json(result);
});
app.get('/v1/metrics/:id', async (c) => {
  const id = c.req.param('id');
  const days = Number(c.req.query('days') ?? 1);
  if (![1, 7, 30, 90].includes(days) || !services.some((s) => s.id === id && s.type !== 'web'))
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
app.get('/v1/maintenance', async (c) =>
  c.json(
    (await query<Notice>(incidents, 'manual', String(Date.now() - 90 * DAY))).filter(
      (n) => n.end! > Date.now(),
    ),
  ),
);
app.get('/v1/incidents', async (c) => c.json(await query<Notice>(incidents, 'events', '', 30)));
app.onError((err, c) => {
  logger.error('Public read failed', { type: err.name });
  return c.body(null, 503);
});
export const handler = handle(app);
