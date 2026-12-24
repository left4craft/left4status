import { evaluateWeb } from './web';
import {
  services,
  freshness,
  type Notice,
  type WebReport,
  type Reading,
  type State,
  type Status,
  type Point,
} from '../contracts';
export type Evaluated = Status & {
  failures: number;
  slow: number;
  critical: number;
  good: number;
  reported?: State;
  startingAt?: number;
  botAt?: number;
  webAt?: number;
  manual?: boolean;
  buffer: Point[];
};
export type Evaluation = { at: number; services: Evaluated[] };
type Input = {
  at: number;
  beats: Record<string, Reading | undefined>;
  checks: Partial<Record<string, boolean>>;
  web?: WebReport;
  notices: Notice[];
  previous?: Evaluation;
};
const fresh = (r: Reading | undefined, at: number) => (r && at - r.received <= 90000 ? r : undefined);
export function evaluate({ at, beats, checks, web, previous, notices }: Input): Evaluation {
  const recent = previous && at - previous.at <= freshness;
  const proxy = fresh(beats.proxy, at);
  return {
    at,
    services: services.map((s) => {
      const old = previous?.services.find((x) => x.id === s.id);
      const manual = notices.find(
        (n) => n.ids.includes(s.id) && n.start <= at && at < (n.end ?? Infinity),
      );
      if (s.type === 'web') return evaluateWeb(s.id, at, web, old, manual);
      const last = recent ? old : undefined;
      const bot = s.type === 'bot';
      const beat = fresh(beats[s.id], at);
      const ready = beat?.state === 'ready';
      const startingAt = beat?.state === 'starting' ? (last?.startingAt ?? at) : undefined;
      const starting = startingAt !== undefined && at - startingAt < 90000;
      // There is no external probe for Discord. Only count silence after the first signed sample.
      const botAt = bot ? (beats[s.id]?.timestamp ?? old?.botAt) : undefined;
      let failure: string | undefined;
      if (beat?.state === 'stopped') failure = bot ? 'Bot stopped' : 'Server stopped';
      else if (beat?.state === 'stalled')
        failure = bot ? 'Disconnected from Discord' : 'Game thread stalled';
      else if (bot) {
        if (!beat && botAt !== undefined) failure = 'Heartbeat missing';
      } else {
        const reachable =
          s.type === 'proxy'
            ? checks[s.id]
            : proxy?.state === 'ready'
              ? proxy.backends?.[s.id]
              : undefined;
        if (!starting && reachable === false) failure = 'Unreachable';
      }
      const failures = failure ? (last?.failures ?? 0) + 1 : 0;
      const tps = ready ? beat.tps : undefined;
      const slow = tps !== undefined && tps < 18 ? (last?.slow ?? 0) + 1 : 0;
      const critical = tps !== undefined && tps < 15 ? (last?.critical ?? 0) + 1 : 0;
      let state: State = 'online',
        reason = 'Operational';
      if (manual) {
        state = manual.kind === 'maintenance' ? 'maintenance' : 'offline';
        reason = manual.title;
      } else if (failure && failures >= 2) {
        state = 'offline';
        reason = failure;
      } else if (failure) {
        state = last?.state === 'offline' ? 'offline' : 'unknown';
        reason = 'Confirming connectivity';
      } else if (!ready) {
        state = 'unknown';
        reason = starting
          ? 'Starting up'
          : beat?.state === 'starting'
            ? 'Startup delayed'
            : 'Heartbeat missing';
      } else if (critical >= 3) {
        state = 'severe';
        reason = 'Severe tick lag';
      } else if (slow >= 3) {
        state = 'degraded';
        reason = 'Slow ticks';
      }
      // One ready heartbeat can remain fresh for two polls. It cannot confirm a bot recovery twice.
      const repeated = bot && botAt === last?.botAt;
      const good = state === 'online' && slow === 0 ? (last?.good ?? 0) + (repeated ? 0 : 1) : 0;
      // A startup sample or a skipped poll must not clear a confirmed Discord outage.
      const recovering = bot ? old?.reported : last?.state;
      if (
        recovering &&
        state === 'online' &&
        good < 2 &&
        ['offline', 'degraded', 'severe'].includes(recovering)
      ) {
        state = recovering;
        reason = 'Waiting for recovery';
      }
      const buffer =
        last?.buffer.filter((p) => Math.floor(p[0] / 300000) === Math.floor(at / 300000)) ?? [];
      if (ready && !bot) buffer.push([at, beat.players ?? null, tps ?? null, beat.mspt ?? null]);
      // Keep unconfirmed observations out of the incident stream.
      const unconfirmed = failures === 1 || (bot && state === 'unknown');
      const reported = !manual && unconfirmed ? old?.reported : state;
      return {
        id: s.id,
        state,
        reported,
        startingAt,
        botAt,
        reason,
        since: old?.state === state ? old.since : at,
        failures,
        slow,
        critical,
        good,
        buffer,
        ...(ready && !bot ? { players: beat.players, tps, mspt: beat.mspt } : {}),
      };
    }),
  };
}
/** The game servers restart for updates every day at 6:30am Pacific: 13:30 UTC in summer, 14:30 in winter. */
export const updating = (at: number) => {
  const minute = Math.floor(at / 60000) % 1440;
  return minute >= 810 && minute < 990;
};
/** Game servers and the bot, once down for 45 minutes, whatever the reason. Each outage counts once. */
export const stillDown = (previous: Evaluation | undefined, current: Evaluation) =>
  current.services.filter(
    (s) =>
      services.find((d) => d.id === s.id)!.type !== 'web' &&
      s.state === 'offline' &&
      current.at - s.since >= 45 * 60000 &&
      previous &&
      previous.at - s.since < 45 * 60000,
  );
export const publicStatus = ({ id, state, reason, since, players, tps, mspt }: Evaluated): Status => ({
  id,
  state,
  reason,
  since,
  players,
  tps,
  mspt,
});
export function aggregate(points: Point[], at: number): Point {
  const average = (index: 1 | 2 | 3) => {
    const values = points.map((p) => p[index]).filter((x): x is number => x !== null);
    return values.length
      ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(index === 1 ? 0 : 2))
      : null;
  };
  return [at, average(1), average(2), average(3)];
}
export function changes(previous: Evaluation | undefined, current: Evaluation) {
  return current.services.filter((s) => {
    const old = previous?.services.find((o) => o.id === s.id);
    if (!old?.reported && s.reported === 'online') return false;
    return old && s.reported !== undefined && s.reported !== old.reported;
  });
}
