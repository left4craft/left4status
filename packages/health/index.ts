import {
  services,
  freshness,
  type Notice,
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
  buffer: Point[];
};
export type Evaluation = { at: number; services: Evaluated[] };
type Input = {
  at: number;
  beats: Record<string, Reading | undefined>;
  checks: Partial<Record<string, boolean | 'blocked'>>;
  notices: Notice[];
  previous?: Evaluation;
};
const fresh = (r: Reading | undefined, at: number) => (r && at - r.received <= 90000 ? r : undefined);
export function evaluate({ at, beats, checks, previous, notices }: Input): Evaluation {
  const recent = previous && at - previous.at <= freshness;
  const proxy = fresh(beats.proxy, at);
  return {
    at,
    services: services.map((s) => {
      const old = previous?.services.find((x) => x.id === s.id);
      const consecutive = previous && Math.floor(at / 60000) === Math.floor(previous.at / 60000) + 1;
      const last = (s.type === 'web' ? consecutive : recent) ? old : undefined;
      const beat = fresh(beats[s.id], at);
      const ready = beat?.state === 'ready';
      const reachable =
        s.type === 'paper'
          ? proxy?.state === 'ready'
            ? proxy.backends?.[s.id]
            : undefined
          : checks[s.id];
      const startingAt = beat?.state === 'starting' ? (last?.startingAt ?? at) : undefined;
      const unverified = s.type === 'web' && typeof reachable !== 'boolean';
      const starting = startingAt !== undefined && at - startingAt < 90000;
      const fail =
        (!starting && reachable === false) || beat?.state === 'stopped' || beat?.state === 'stalled';
      const failures = fail ? (last?.failures ?? 0) + 1 : 0;
      const tps = ready ? beat.tps : undefined;
      const slow = tps !== undefined && tps < 18 ? (last?.slow ?? 0) + 1 : 0;
      const critical = tps !== undefined && tps < 15 ? (last?.critical ?? 0) + 1 : 0;
      const manual = notices.find(
        (n) => n.ids.includes(s.id) && n.start <= at && at < (n.end ?? Infinity),
      );
      let state: State = 'online',
        reason = 'Operational';
      if (manual) {
        state = manual.kind === 'maintenance' ? 'maintenance' : 'offline';
        reason = manual.title;
      } else if (unverified) {
        state = 'unknown';
        reason = reachable === 'blocked' ? 'Monitoring request blocked' : 'No web check';
      } else if (failures >= 2) {
        state = 'offline';
        reason =
          beat?.state === 'stalled'
            ? 'Game thread stalled'
            : beat?.state === 'stopped'
              ? 'Server stopped'
              : 'Unreachable';
      } else if (fail) {
        state = last?.state === 'offline' ? 'offline' : 'unknown';
        reason = 'Confirming connectivity';
      } else if (s.type !== 'web' && !ready) {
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
      const good = state === 'online' && slow === 0 ? (last?.good ?? 0) + 1 : 0;
      // An inconclusive web check breaks the success streak without clearing an outage.
      const recovering = s.type === 'web' ? old?.reported : last?.state;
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
      if (ready) buffer.push([at, beat.players ?? null, tps ?? null, beat.mspt ?? null]);
      // Keep unconfirmed observations out of the incident stream.
      const reported = !manual && (failures === 1 || unverified) ? old?.reported : state;
      return {
        id: s.id,
        state,
        reported,
        startingAt,
        reason,
        since: old?.state === state ? old.since : at,
        failures,
        slow,
        critical,
        good,
        buffer,
        ...(ready ? { players: beat.players, tps, mspt: beat.mspt } : {}),
      };
    }),
  };
}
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
