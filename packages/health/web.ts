import {
  freshness,
  type Notice,
  type State,
  type WebReport,
  type WebSample,
  type WebService,
} from '../contracts';
import type { Evaluated } from './index';

function classify({ probe, traffic }: WebSample): [State, string] {
  const { ok = 0, errors = 0 } = traffic ?? {};
  // Don't let an isolated 5xx on a quiet site override a working page.
  const elevated = ok + errors >= 5 && errors >= 2 && errors / (ok + errors) >= 0.2;
  if (probe === 'down' && !ok) return ['offline', 'Cloudflare hosting check failed'];
  if (elevated) return ['degraded', 'High public request error rate'];
  if (probe === 'down') return ['degraded', 'Hosting check failed despite recent successful requests'];
  if (probe === 'blocked') {
    return ok ? ['online', 'Public requests succeeding'] : ['unknown', 'Cloudflare check blocked'];
  }
  if (ok) return ['online', 'Operational'];
  return [
    'online',
    traffic
      ? 'Hosting healthy · No recent successful visits'
      : 'Hosting healthy · Analytics unavailable',
  ];
}

export function evaluateWeb(
  id: WebService['id'],
  at: number,
  report?: WebReport,
  old?: Evaluated,
  manual?: Notice,
): Evaluated {
  const fresh = report && at - report.timestamp < freshness && report.timestamp <= at + 15000;
  const sample = fresh ? report[id] : undefined;
  const stamp = sample ? report?.timestamp : undefined;
  // Scheduler jitter can expose the same report to two Lambda invocations.
  // Reusing it must not count as another failure or another recovery.
  if (stamp && old?.webAt === stamp && !manual && !old.manual) return old;
  const consecutive = stamp && old?.webAt === stamp - 60000 && !old.manual;
  const [observed, detail] = sample
    ? classify(sample)
    : ['unknown' as const, 'Cloudflare report missing or stale'];
  const streak = (target: State, prior = 0) =>
    !manual && observed === target ? (consecutive ? prior : 0) + 1 : 0;
  const failures = streak('offline', old?.failures);
  const good = streak('online', old?.good);
  const slow = streak('degraded', old?.slow);
  let state: State = observed;
  let reported: State | undefined = observed;
  let reason = detail;
  if (manual) {
    state = reported = manual.kind === 'maintenance' ? 'maintenance' : 'offline';
    reason = manual.title;
  } else if (observed === 'unknown') {
    reported = old?.reported;
  } else if (old?.reported !== observed) {
    const recovering = old?.reported === 'offline' || old?.reported === 'degraded';
    if (failures === 1 || slow === 1 || (recovering && good === 1)) {
      reported = old?.reported;
      state = recovering ? old.reported! : 'unknown';
      reason = good ? 'Waiting for recovery' : 'Confirming connectivity';
    }
  }
  return {
    id,
    state,
    reported,
    reason,
    since: old?.state === state ? old.since : at,
    webAt: stamp,
    manual: !!manual,
    good,
    failures,
    slow,
    critical: 0,
    buffer: [],
  };
}
