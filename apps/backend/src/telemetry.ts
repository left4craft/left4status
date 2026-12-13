import type { Beat } from '../../../packages/contracts';

// Only emit fields we own. Neither arbitrary log text nor backend names are dimensions.
export function heartbeatEvent(beat: Beat, received: number) {
  const metrics: { Name: string; Unit: string }[] = [];
  const values: Record<string, number> = {};
  function metric(name: string, unit: string, value: number | undefined) {
    if (value === undefined) return;
    metrics.push({ Name: name, Unit: unit });
    values[name] = value;
  }
  metric('Ready', 'Count', beat.state === 'ready' ? 1 : 0);
  metric('HeapUsed', 'Percent', beat.heapPercent);
  if (beat.state === 'ready') {
    metric('Players', 'Count', beat.players);
    metric('TPS', 'None', beat.tps);
    metric('MSPT', 'Milliseconds', beat.mspt);
  }
  return {
    _aws: {
      Timestamp: received,
      CloudWatchMetrics: [{ Namespace: 'Left4Status', Dimensions: [['Server']], Metrics: metrics }],
    },
    event: 'heartbeat',
    Server: beat.server,
    state: beat.state,
    ...values,
    ...(beat.backends && { backends: beat.backends }),
  };
}

export function emitHeartbeat(beat: Beat, received: number) {
  // EMF requires a single bare JSON line, without a timestamp or logger prefix.
  process.stdout.write(JSON.stringify(heartbeatEvent(beat, received)) + '\n');
}
