import { z } from 'zod';
import { services } from '../../config/services';
export { services };
export { freshness } from '../../config/services';
export type WebService = {
  name: string;
  type: 'web';
  url: string;
} & ({ id: 'website' | 'wiki' | 'downloads'; title: string } | { id: 'links'; redirectTo: string });
export type Service =
  WebService | { id: string; name: string; type: 'proxy' | 'paper' | 'bot'; url?: never };
export type State = 'online' | 'degraded' | 'severe' | 'offline' | 'unknown' | 'maintenance';
export type Status = {
  id: string;
  state: State;
  since: number;
  reason: string;
  players?: number;
  tps?: number;
  mspt?: number;
};
export type Snapshot = { at: number; services: Status[] };
export type Notice = {
  start: number;
  end?: number;
  ids: string[];
  title: string;
  kind: 'maintenance' | 'incident';
};
export type Day = { date: string; counts: Partial<Record<State, number>> };
export type History = Record<string, Day[]>;
export type Point = [time: number, players: number | null, tps: number | null, mspt: number | null];
export const DAY = 86400000;
export const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export function uptime(days: Day[]) {
  let good = 0,
    total = 0;
  for (const { counts: c } of days) {
    const available = (c.online ?? 0) + (c.degraded ?? 0) + (c.severe ?? 0);
    good += available;
    total += available + (c.offline ?? 0);
  }
  return total ? ((100 * good) / total).toFixed(2) + '%' : '—';
}
const base = z.object({
  version: z.literal(1),
  server: z.string().max(40),
  timestamp: z.number().int().positive(),
  state: z.enum(['starting', 'ready', 'stopped', 'stalled']),
});
const players = z.number().int().min(0).max(1000000);
export const heartbeat = base
  .extend({
    heapPercent: z.number().min(0).max(100).optional(),
    players: players.optional(),
    tps: z.number().min(0).max(25).optional(),
    mspt: z.number().min(0).max(60000).optional(),
    backends: z.record(z.string().max(40), z.boolean()).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    const svc = services.find((s) => s.id === b.server);
    if (svc?.type === 'bot') {
      if ([b.heapPercent, b.players, b.tps, b.mspt, b.backends].some((v) => v !== undefined))
        ctx.addIssue({ code: 'custom', message: 'Bot heartbeats only report readiness' });
      return;
    }
    if (
      !svc ||
      svc.type === 'web' ||
      (svc.type === 'paper' && b.backends !== undefined) ||
      (svc.type === 'proxy' && (b.tps !== undefined || b.mspt !== undefined)) ||
      Object.keys(b.backends ?? {}).some(
        (id) => !services.some((s) => s.type === 'paper' && s.id === id),
      ) ||
      (b.state === 'ready' &&
        (b.players === undefined ||
          (svc.type === 'paper' ? b.tps === undefined || b.mspt === undefined : !b.backends)))
    )
      ctx.addIssue({ code: 'custom', message: 'Unknown service or incomplete sample' });
  });
export type Beat = z.infer<typeof heartbeat>;
export type Reading = Beat & { received: number };
export const notice = z
  .object({
    start: z.number().int(),
    end: z.number().int(),
    ids: z.array(z.string()).min(1),
    title: z.string().trim().min(1).max(180),
    kind: z.enum(['maintenance', 'incident']),
  })
  .refine((n) => n.end > n.start && n.ids.every((id) => services.some((s) => s.id === id)));

// Only per-host totals are reported. Missing analytics is distinct from a quiet site.
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const webSample = z
  .object({
    probe: z.enum(['up', 'down', 'blocked']),
    traffic: z.object({ ok: count, errors: count }).strict().optional(),
  })
  .strict();
export const webReport = z
  .object({
    version: z.literal(1),
    timestamp: z.number().int().positive().multipleOf(60000),
    website: webSample,
    wiki: webSample,
    // The Worker can enable each additional zone independently during rollout.
    links: webSample.optional(),
    downloads: webSample.optional(),
  })
  .strict();
export type WebSample = z.infer<typeof webSample>;
export type WebReport = z.infer<typeof webReport>;
