import { expect, test } from 'vitest';
import {
  evaluate,
  aggregate,
  changes,
  stillDown,
  updating,
  type Evaluation,
} from '../../packages/health';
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
    checks: { proxy: publicUp },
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

test('bot silence only counts after enrollment and recovery needs distinct ready heartbeats', () => {
  let previous: Evaluation | undefined;
  let beat: Reading | undefined;
  function step(state?: Reading['state'], maintenance = false) {
    const time = (previous?.at ?? at) + 60000;
    if (state) beat = { version: 1, server: 'left4bot', timestamp: time, received: time, state };
    const next = evaluate({
      at: time,
      previous,
      beats: { left4bot: beat },
      checks: {},
      notices: maintenance
        ? [{ kind: 'maintenance', ids: ['left4bot'], start: time, title: 'Upgrade' }]
        : [],
    });
    const bot = next.services.find((s) => s.id === 'left4bot')!;
    expect(bot.buffer).toEqual([]);
    const events = changes(previous, next).map((s) => s.id);
    previous = next;
    return [bot.state, bot.reason, events];
  }
  expect(step()).toEqual(['unknown', 'Heartbeat missing', []]);
  expect(step()).toEqual(['unknown', 'Heartbeat missing', []]);
  expect(step('ready')).toEqual(['online', 'Operational', []]);
  expect(step()).toEqual(['online', 'Operational', []]);
  expect(step()).toEqual(['unknown', 'Confirming connectivity', []]);
  expect(step()).toEqual(['offline', 'Heartbeat missing', ['left4bot']]);
  expect(step()).toEqual(['offline', 'Heartbeat missing', []]);
  expect(step('ready')).toEqual(['offline', 'Waiting for recovery', []]);
  expect(step()).toEqual(['offline', 'Waiting for recovery', []]);
  expect(step('ready')).toEqual(['online', 'Operational', ['left4bot']]);
  expect(step('stalled')).toEqual(['unknown', 'Confirming connectivity', []]);
  expect(step('ready')).toEqual(['online', 'Operational', []]);
  expect(step('stalled')).toEqual(['unknown', 'Confirming connectivity', []]);
  expect(step('stalled')).toEqual(['offline', 'Disconnected from Discord', ['left4bot']]);
  expect(step('stopped')).toEqual(['offline', 'Bot stopped', []]);
  expect(step('starting')).toEqual(['unknown', 'Starting up', []]);
  expect(step('ready')).toEqual(['offline', 'Waiting for recovery', []]);
  expect(step('ready', true)).toEqual(['maintenance', 'Upgrade', ['left4bot']]);
});

test('web incidents require confirmed failures and recoveries, even across blocked probes', () => {
  let previous: Evaluation | undefined;
  const step = (website?: boolean | 'blocked') => {
    const next = evaluate({
      at: (previous?.at ?? at) + 60000,
      beats: {},
      notices: [],
      checks: {},
      web:
        website === undefined
          ? undefined
          : {
              version: 1,
              timestamp: (previous?.at ?? at) + 60000,
              website: { probe: website === true ? 'up' : website === false ? 'down' : 'blocked' },
              wiki: { probe: 'up' },
            },
      previous,
    });
    const state = next.services.find((s) => s.id === 'website')!.state;
    const events = changes(previous, next).map((s) => s.id);
    previous = next;
    return [state, events];
  };
  expect(step()).toEqual(['unknown', []]);
  expect(step(true)).toEqual(['online', []]);
  expect(step(false)).toEqual(['unknown', []]);
  expect(step('blocked')).toEqual(['unknown', []]);
  expect(step(false)).toEqual(['unknown', []]);
  expect(step(false)).toEqual(['offline', ['website']]);
  expect(step(false)).toEqual(['offline', []]);
  expect(step(true)).toEqual(['offline', []]);
  expect(step('blocked')).toEqual(['unknown', []]);
  expect(step(true)).toEqual(['offline', []]);
  expect(step(true)).toEqual(['online', ['website']]);
  expect(step('blocked')).toEqual(['unknown', []]);
  expect(step(true)).toEqual(['online', []]);
});

test('a skipped minute resets the web failure streak', () => {
  const check = (timestamp: number) => ({
    beats: {},
    notices: [],
    checks: {},
    at: timestamp,
    web: { version: 1, timestamp, wiki: { probe: 'down' }, website: { probe: 'up' } } as const,
  });
  const first = evaluate(check(at));
  const second = evaluate({ ...check(at + 120000), previous: first });
  expect(second.services.find((s) => s.id === 'wiki')?.failures).toBe(1);
  expect(changes(first, second)).toEqual([]);
});
test('a game server that stays down is reported once, after 45 minutes', () => {
  const minutes = (n: number, state: 'offline' | 'online' = 'offline', id = 'hub') =>
    ({ at: at + n * 60000, services: [{ id, state, since: at }] }) as unknown as Evaluation;
  expect(stillDown(minutes(43), minutes(44))).toHaveLength(0);
  expect(stillDown(minutes(44), minutes(45))).toHaveLength(1);
  expect(stillDown(minutes(45), minutes(46))).toHaveLength(0);
  expect(stillDown(minutes(40), minutes(50))).toHaveLength(1);
  expect(stillDown(minutes(44, 'offline', 'left4bot'), minutes(45, 'offline', 'left4bot'))).toHaveLength(
    1,
  );
  expect(stillDown(minutes(44, 'online'), minutes(45, 'online'))).toHaveLength(0);
  expect(stillDown(minutes(44, 'offline', 'wiki'), minutes(45, 'offline', 'wiki'))).toHaveLength(0);
});
test('daily updates run from 19:30 to 21:30 UTC', () => {
  const time = (clock: string) => updating(Date.parse(`2026-12-24T${clock}:00Z`));
  expect(['19:29', '19:30', '21:29', '21:30'].map(time)).toEqual([false, true, true, false]);
});
