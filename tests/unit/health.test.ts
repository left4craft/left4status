import { expect, test } from 'vitest';
import { evaluate, aggregate, changes, type Evaluation } from '../../packages/health';
import { uptime, type Reading } from '../../packages/contracts';
const at = 1700000000000;
const reading: Reading = {
  server: 'hub',
  received: at,
  timestamp: at,
  version: 1,
  state: 'ready',
  tps: 20,
  mspt: 14,
  players: 4,
};
function sample({
  previous,
  beat = reading,
  reach = true,
  publicUp = true,
}: { previous?: Evaluation; beat?: Reading; reach?: boolean; publicUp?: boolean } = {}) {
  return evaluate({
    at,
    beats: { hub: beat, proxy: { ...reading, server: 'proxy', backends: { hub: reach } } },
    checks: { proxy: publicUp, website: true },
    previous,
    notices: [],
  });
}
const hub = (e: Evaluation) => e.services.find((s) => s.id === 'hub')!;
test('missing heartbeat alone is unknown and corroborated failure is offline', () => {
  const beat = { ...reading, received: at - 91000 };
  expect(hub(sample({ beat })).state).toBe('unknown');
  const first = sample({ beat, reach: false });
  expect(hub(first).state).toBe('unknown');
  const down = sample({ previous: first, beat, reach: false });
  expect(hub(down).state).toBe('offline');
  const one = sample({ previous: down });
  expect(hub(one).state).toBe('offline');
  expect(hub(sample({ previous: one })).state).toBe('online');
});
test('proxy external ping overrides a healthy heartbeat', () => {
  const first = sample({ publicUp: false });
  expect(sample({ previous: first, publicUp: false }).services[0].state).toBe('offline');
});
test('three poor samples degrade health, maintenance takes precedence', () => {
  let state = sample();
  for (let i = 0; i < 3; i++) state = sample({ previous: state, beat: { ...reading, tps: 14 } });
  expect(hub(state).state).toBe('severe');
  expect(
    hub(
      evaluate({
        at,
        previous: state,
        beats: {},
        checks: {},
        notices: [{ ids: ['hub'], start: at - 10, end: at + 10, title: 'Upgrade', kind: 'maintenance' }],
      }),
    ).state,
  ).toBe('maintenance');
});
test('unknown and maintenance minutes are excluded, no data is distinct from 100%', () => {
  expect(uptime([])).toBe('—');
  expect(
    uptime([
      { date: 'today', counts: { online: 50, degraded: 10, offline: 40, maintenance: 50, unknown: 50 } },
    ]),
  ).toBe('60.00%');
  expect(
    aggregate(
      [
        [1, 1, 20, null],
        [2, 3, 18, null],
      ],
      2,
    ),
  ).toEqual([2, 2, 19, null]);
});

test('one failed ping does not notify, continued outage sends one change', () => {
  const up = sample();
  const first = sample({ previous: up, publicUp: false });
  const down = sample({ previous: first, publicUp: false });
  expect(changes(up, first)).toEqual([]);
  expect(changes(first, sample({ previous: first }))).toEqual([]);
  expect(changes(first, down).map((s) => s.id)).toEqual(['proxy']);
  expect(changes(down, sample({ previous: down, publicUp: false }))).toEqual([]);
});
